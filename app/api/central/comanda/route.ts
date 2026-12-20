import {outlineComanda} from "../../../../central/comanda-glyphs.mjs";
import {current} from '../../../../central/auth.mjs';
import {query,live} from '../../../../central/store.mjs';
import {NextResponse} from 'next/server';
type OrderRequestBody = {
  orderCode?: string;
  name?: string;
  phone?: string;
  birthDate?: string | null;
  eventDate?: string;
  eventTime?: string;
  service?: string;
  address?: string;
  items?: Array<{
    name?: string;
    variant?: string;
    type?: string;
    quantity?: number;
    totalCents?: number;
  }>;
  totalCents?: number;
  paymentMethod?: string;
  planPaymentMode?: string | null;
  planTermsAccepted?: boolean;
  personalization?: {
    phrase?: string;
    age?: string;
    decoration?: string;
    colors?: string;
    wrappers?: string;
    manual?: string;
  };
  summary?: {
    productsCents?: number;
    couponCode?: string;
    couponDiscountCents?: number;
    pixDiscountCents?: number;
    deliveryCents?: number;
    totalCents?: number;
    depositCents?: number;
    balanceCents?: number;
    paidCents?: number;
    planCents?: number;
    balancePaymentMethod?: string;
  };
};


function onlyDigits(value?: string): string {
  return String(value || "").replace(/\D/g, "");
}

function normalizeWhatsappNumber(value?: string): string {
  let digits = onlyDigits(value);
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.startsWith("0") && digits.length >= 12 && !digits.startsWith("55")) {
    digits = digits.slice(1);
  }
  return digits.startsWith("55") ? digits : `55${digits}`;
}

function formatDateForMessage(value?: string): string {
  if (!value) return "A combinar";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function formatMoneyFromCents(value?: number): string {
  return (Number(value || 0) / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}


function escapeXml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapComandaText(value: string, maxChars = 48): string[] {
  const words = String(value || "Não informado").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ["Não informado"];
}

function buildComandaSvg(body: OrderRequestBody, orderCode: string, logoDataUri = ""): string {
  const clientName = body.name?.trim() || "Cliente";
  const clientPhone = body.phone?.trim() || "Não informado";
  const dateLabel = formatDateForMessage(body.eventDate);
  const timeLabel = body.eventTime || "A combinar";
  const service = body.service || "A combinar";
  const isPickup = service.toLowerCase().includes("retirada");
  const address = body.address || (isPickup ? "Rua Antônio Eustáquio Pinheiro, 50, Solar do Barreiro, Belo Horizonte - MG" : "Não informado");
  const summary = body.summary || {};
  const totalCents = Number(summary.totalCents ?? body.totalCents ?? 0);
  const depositCents = Number(summary.depositCents ?? Math.round(totalCents * 0.6));
  const balanceCents = Number(summary.balanceCents ?? Math.max(0, totalCents - depositCents));
  const paidCents = typeof summary.paidCents === "number" ? summary.paidCents : undefined;
  const items = body.items || [];
  const productsCents = Number(summary.productsCents ?? items.reduce((sum, item) => sum + Number(item.totalCents || 0), 0));
  const couponDiscountCents = Number(summary.couponDiscountCents || 0);
  const pixDiscountCents = Number(summary.pixDiscountCents || 0);
  const deliveryCents = typeof summary.deliveryCents === "number" && Number.isFinite(summary.deliveryCents)
    ? summary.deliveryCents
    : undefined;
  const deliveryLine = isPickup
    ? "Retirada: sem taxa de entrega"
    : deliveryCents !== undefined
      ? "Taxa de entrega: " + formatMoneyFromCents(deliveryCents)
      : "Taxa de entrega: não informada";
  const personalization = body.personalization || {};
  const parts: string[] = [];
  let y = 214;

  const addText = (
    value: string,
    opts: { x?: number; size?: number; color?: string; weight?: number | string; maxChars?: number; lineHeight?: number } = {},
  ) => {
    const x = opts.x ?? 48;
    const size = opts.size ?? 20;
    const color = opts.color ?? "#4b2e25";
    const weight = opts.weight ?? 400;
    const lines = wrapComandaText(value, opts.maxChars ?? Math.floor(610 / (size * 0.56)));
    for (const line of lines) {
      parts.push('<text x="' + x + '" y="' + y + '" font-family="Arial, Helvetica, sans-serif" font-size="' + size + '" font-weight="' + weight + '" fill="' + color + '">' + escapeXml(line) + '</text>');
      y += opts.lineHeight ?? Math.round(size * 1.55);
    }
  };
  const addSection = (heading: string) => {
    y += 15;
    parts.push('<rect x="36" y="' + (y - 24) + '" width="648" height="38" rx="9" fill="#f5dcda"/>');
    addText(heading.toUpperCase(), { x: 52, size: 16, color: "#9c4f59", weight: 700, maxChars: 55, lineHeight: 26 });
    y += 12;
  };
  const addRule = () => {
    y += 3;
    parts.push('<line x1="48" y1="' + y + '" x2="672" y2="' + y + '" stroke="#ead7c9" stroke-width="1.5"/>');
    y += 20;
  };

  addText("CLIENTE", { size: 14, color: "#9c4f59", weight: 700, maxChars: 60, lineHeight: 22 });
  addText(clientName, { size: 25, weight: 700, maxChars: 40, lineHeight: 34 });
  addText("WhatsApp: " + clientPhone, { size: 17, color: "#806b63", maxChars: 58, lineHeight: 25 });
  addText("Data: " + dateLabel + "   |   Horário: " + timeLabel, { size: 18, weight: 600, maxChars: 53, lineHeight: 28 });
  addText("Modalidade: " + service, { size: 17, maxChars: 55, lineHeight: 26 });
  addText((isPickup ? "Retirada: " : "Endereço: ") + address, { size: 17, maxChars: 55, lineHeight: 26 });
  addRule();

  addSection("Itens da encomenda");
  if (items.length) {
    for (const item of items) {
      const quantity = Number(item.quantity || 1);
      const itemName = item.name || item.type || "Item";
      const variant = item.variant ? " — " + item.variant : "";
      addText(quantity + " × " + itemName + variant, { size: 19, weight: 600, maxChars: 50, lineHeight: 29 });
      addText(formatMoneyFromCents(item.totalCents), { x: 58, size: 17, color: "#6f493d", maxChars: 58, lineHeight: 25 });
      y += 5;
    }
  } else {
    addText("Itens não informados", { size: 18, maxChars: 55 });
  }
  addRule();

  const personalLines = [
    personalization.phrase ? "Frase: " + personalization.phrase : "",
    personalization.age ? "Idade: " + personalization.age : "",
    personalization.decoration ? "Decoração: " + personalization.decoration : "",
    personalization.colors ? "Cores: " + personalization.colors : "",
    personalization.wrappers ? "Embalagens: " + personalization.wrappers : "",
    personalization.manual ? "Observações: " + personalization.manual : "",
  ].filter(Boolean);
  if (personalLines.length) {
    addSection("Personalização");
    for (const line of personalLines) addText(line, { size: 17, maxChars: 55, lineHeight: 26 });
    addRule();
  }

  addSection("Resumo financeiro");
  addText("Produtos: " + formatMoneyFromCents(productsCents), { size: 18, weight: 600, maxChars: 48, lineHeight: 29 });
  if (couponDiscountCents > 0) {
    addText((summary.couponCode ? "Desconto do cupom: -" : "Desconto: -") + formatMoneyFromCents(couponDiscountCents), { size: 17, color: "#6f493d", maxChars: 50, lineHeight: 27 });
  }
  if (pixDiscountCents > 0) {
    addText("Desconto no Pix: -" + formatMoneyFromCents(pixDiscountCents), { size: 17, color: "#6f493d", maxChars: 50, lineHeight: 27 });
  }
  addText(deliveryLine, { size: 19, weight: 700, color: "#9c4f59", maxChars: 49, lineHeight: 31 });
  y += 6;
  addText("VALOR TOTAL", { size: 15, color: "#806b63", weight: 700, maxChars: 55, lineHeight: 25 });
  y += 18;
  addText(formatMoneyFromCents(totalCents), { size: 34, color: "#9c4f59", weight: 700, maxChars: 30, lineHeight: 48 });
  y += 3;
  if (paidCents !== undefined) {
    addText("Recebido: " + formatMoneyFromCents(paidCents), { size: 18, weight: 600, maxChars: 48, lineHeight: 29 });
    addText((paidCents >= totalCents ? "QUITADO — saldo: " : "Falta receber: ") + formatMoneyFromCents(Math.max(0,totalCents-paidCents)), { size: 20, color: "#9c4f59", weight: 700, maxChars: 48, lineHeight: 31 });
    if (paidCents < depositCents) addText("Falta para a entrada: " + formatMoneyFromCents(depositCents-paidCents), { size: 17, maxChars: 52, lineHeight: 27 });
  } else {
    addText("Entrada prevista (60%): " + formatMoneyFromCents(depositCents), { size: 18, weight: 600, maxChars: 48, lineHeight: 29 });
    addText("Saldo previsto (40%): " + formatMoneyFromCents(balanceCents), { size: 18, maxChars: 48, lineHeight: 29 });
  }
  addText("Pagamento informado: " + (body.paymentMethod || "Não informado"), { size: 17, color: "#6f493d", maxChars: 52, lineHeight: 27 });
  y += 22;

  const height = y + 100;
  const logo = logoDataUri
    ? '<image x="39" y="27" width="123" height="126" preserveAspectRatio="xMidYMid meet" href="' + logoDataUri + '"/>'
    : '<text x="100" y="96" text-anchor="middle" font-family="Georgia, serif" font-size="28" font-weight="700" fill="#9c4f59">B&amp;B</text>';

  return outlineComanda([
    '<svg xmlns="http://www.w3.org/2000/svg" width="720" height="' + height + '" viewBox="0 0 720 ' + height + '">',
    '<rect width="720" height="' + height + '" fill="#fff8ee"/>',
    '<rect x="0" y="0" width="720" height="190" fill="#9c4f59"/>',
    '<circle cx="660" cy="30" r="95" fill="#f5dcda" opacity=".12"/>',
    '<circle cx="30" cy="180" r="80" fill="#fffdf8" opacity=".08"/>',
    '<rect x="27" y="21" width="147" height="140" rx="16" fill="#fffdf8"/>',
    logo,
    '<text x="194" y="52" font-family="Arial, Helvetica, sans-serif" font-size="14" font-weight="700" letter-spacing="1.8" fill="#f5dcda">DOCERIA ARTESANAL</text>',
    '<text x="194" y="86" font-family="Georgia, serif" font-size="26" font-weight="700" fill="#fffdf8">Brigadeiro &amp; Beijinho</text>',
    '<text x="194" y="116" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="600" letter-spacing="1.1" fill="#fffdf8">COMANDA DE ENCOMENDA</text>',
    '<rect x="194" y="135" width="452" height="31" rx="15" fill="#fffdf8"/>',
    '<text x="420" y="156" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" fill="#9c4f59">' + escapeXml(orderCode) + '</text>',
    ...parts,
    '<line x1="48" y1="' + (height - 63) + '" x2="672" y2="' + (height - 63) + '" stroke="#ead7c9" stroke-width="1.5"/>',
    '<text x="360" y="' + (height - 34) + '" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="14" fill="#806b63">Comanda gerada automaticamente • Confira os detalhes antes de produzir</text>',
    '</svg>',
  ].join(""));
}


export const dynamic='force-dynamic';
export async function GET(req:Request){
 const code=new URL(req.url).searchParams.get('code');
 const noStore={'Cache-Control':'private, no-store'};
 if(!code||!/^[A-Za-z0-9-]{3,80}$/.test(code))return NextResponse.json({error:'Código da comanda inválido.'},{status:400,headers:noStore});
 if(!live())return NextResponse.json({error:'Central indisponível.'},{status:503,headers:noStore});
 try{
  if((await current(req)).role!=='admin')return NextResponse.json({error:'A abertura de comandas é restrita à administração.'},{status:403,headers:noStore});
 }catch(error){
  const err=error as Error & {status?:number};
  if(err.status===401){
   return new Response(null,{status:303,headers:{...noStore,Location:'/central?comanda='+encodeURIComponent(code)}});
  }
  return NextResponse.json({error:err.status===403?'A abertura de comandas é restrita à administração.':'Não foi possível verificar seu acesso. Tente novamente.'},{status:err.status===403?403:503,headers:noStore});
 }
 try{
  const [o]=await query('SELECT * FROM orders WHERE code=?',code);
  if(!o)return new Response(null,{status:404});
  let png:Uint8Array;
  if(o.source==='clickup'){
   const [file]=await query('SELECT png FROM legacy_files WHERE code=?',code);
   if(!file)return new Response(null,{status:404});
   png=Buffer.from(file.png,'base64');
  }else{
   const d=JSON.parse(o.details);
   const body:OrderRequestBody={name:o.name,phone:o.phone,service:o.service,address:o.address,eventDate:o.event_at.slice(0,10),eventTime:o.event_at.slice(11,16),items:d.items,paymentMethod:d.paymentMethod,personalization:d.personalization,summary:{...d.summary,totalCents:o.total,depositCents:o.deposit,balanceCents:Math.max(0,o.total-o.paid),paidCents:o.paid}};
   const sharp=(await import('sharp')).default;
   png=await sharp(Buffer.from(buildComandaSvg(body,code))).png().toBuffer();
  }
  return new Response(new Uint8Array(png),{headers:{'Content-Type':'image/png','Cache-Control':'private, no-store','Content-Disposition':'inline; filename="'+code+'-comanda.png"'}});
 }catch{return NextResponse.json({error:'Não foi possível gerar a comanda. Tente novamente mais tarde.'},{status:500,headers:noStore})}
}
