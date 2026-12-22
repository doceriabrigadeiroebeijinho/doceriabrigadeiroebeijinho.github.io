import {query,live} from '../../../central/store.mjs';
import {websiteOrder,recordWebsite,backupResult} from '../../../central/website.mjs';
export const maxDuration=60;
import { ordersClosed, ORDERS_CLOSED_MESSAGE } from "../../natal/deadline";
import { NextResponse } from "next/server";
import { allowedOrderTime, NOTICE_MESSAGE } from "../../catalogo/prazo";

type OrderRequestBody = {
  orderCode?: string;
  name?: string;
  phone?: string;
  waUpdates?: boolean;
  waChoice?: 'auto'|'profile'|'once'|'off';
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
    planCents?: number;
    balancePaymentMethod?: string;
  };
};


export async function POST(request: Request) {
  try {
    if(!live())return NextResponse.json({success:false,error:'Use o site oficial para encomendar.'},{status:403});
    const raw=await request.text();
    if(raw.length>55000)return NextResponse.json({success:false,error:'Pedido muito grande.'},{status:400});
    const body=JSON.parse(raw) as OrderRequestBody;
    if (ordersClosed() && body.items?.some(item => item.name?.startsWith("Natal · "))) {
      return NextResponse.json({success:false,error:ORDERS_CLOSED_MESSAGE}, {status:400});
    }

    const {
      orderCode,
      name,
      phone,
      birthDate,
      eventDate,
      eventTime,
      service,
      address,
      items,
      totalCents,
      paymentMethod,
      planPaymentMode,
      planTermsAccepted,
      personalization,
      summary,
    } = body;

    if (!name?.trim() || !phone?.trim()) {
      return NextResponse.json(
        {
          success: false,
          error: "Nome e WhatsApp são obrigatórios.",
        },
        { status: 400 },
      );
    }

    if (!allowedOrderTime(eventDate,eventTime)) {
      return NextResponse.json({success:false,error:NOTICE_MESSAGE},{status:400});
    }

    const generatedOrderCode =
      orderCode?.trim() || `BB-${Date.now().toString().slice(-6)}`;

    const order=websiteOrder(body,generatedOrderCode);
    const inserted=await recordWebsite(query,order);
    if(!inserted)return NextResponse.json({success:true,orderCode:generatedOrderCode});
    let status='conferir';
    try{
    let scriptUrl = process.env.GOOGLE_APPS_SCRIPT_URL?.trim();

    if(!scriptUrl||!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+(?:\/(?:exec|edit))?\/?$/.test(scriptUrl))throw Error('Integração indisponível');
    if (scriptUrl.endsWith("/edit")) {
      scriptUrl = scriptUrl.slice(0, -5);
    }
    if (!scriptUrl.endsWith("/exec")) {
      scriptUrl = scriptUrl.replace(/\/$/, "") + "/exec";
    }

    const scriptResponse = await fetch(scriptUrl, {
      method: "POST",signal:AbortSignal.timeout(24000),
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify({
        action: "new-order",
        token: process.env.GOOGLE_APPS_SCRIPT_SECRET,
        createdAt: new Date().toISOString(),
        orderCode: generatedOrderCode,
        name: name.trim(),
        phone: phone.trim(),
        birthDate: birthDate || null,
        eventDate: eventDate || "",
        eventTime: eventTime || "",
        service: service || "",
        address: address || "",
        items: items || [],
        totalCents: totalCents || 0,
        paymentMethod: paymentMethod || "",
        planPaymentMode: planPaymentMode || null,
        planTermsAccepted: Boolean(planTermsAccepted),
        personalization: {
          phrase: personalization?.phrase || "",
          age: personalization?.age || "",
          decoration: personalization?.decoration || "",
          colors: personalization?.colors || "",
          wrappers: personalization?.wrappers || "",
          ...(service === "Retirada" ? { manual: "Endereço da retirada: Rua Antônio Eustáquio Pinheiro, 50, Solar do Barreiro, Belo Horizonte - MG" } : {}),
        },
        summary: {
          productsCents: summary?.productsCents || 0,
          couponCode: summary?.couponCode || "",
          couponDiscountCents: summary?.couponDiscountCents || 0,
          pixDiscountCents: summary?.pixDiscountCents || 0,
          deliveryCents: summary?.deliveryCents || 0,
          totalCents: summary?.totalCents || totalCents || 0,
          depositCents: summary?.depositCents || 0,
          balanceCents: order.total-order.deposit,
          planCents: summary?.planCents || 0,
          balancePaymentMethod: summary?.balancePaymentMethod || "",
        },
      }),
      redirect: "follow",
      cache: "no-store",
    });

    if(scriptResponse.ok){
      const copy=await scriptResponse.json();
      if(copy.ok===true && copy.calendarCreated===true && copy.emailSent===true)status='salvo';
    }
    }catch{status='conferir'}
    try{await backupResult(query,order,status)}catch{console.warn('Conferir cópia na planilha.')}
    return NextResponse.json({success:true,orderCode:generatedOrderCode});
  }catch(error){
    const e=error as Error & {status?:number};
    return NextResponse.json({success:false,error:e.status&&e.status<500?e.message:'Não foi possível registrar a encomenda. Tente novamente ou entre em contato com a doceria.'},{status:e.status||503});
  }
}
