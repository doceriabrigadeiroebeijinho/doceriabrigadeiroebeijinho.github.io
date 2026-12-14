export const COUPONS = {
  FRETEGRATIS: 0,
  DOCE5: 5,
  DOCE10: 10,
  PIMENTA5: 5,
} as const;

type CakeDecorationOption = {
  id: string;
  label: string;
  prices: Record<string, number>;
  requires48h?: boolean;
};

export const cakeDecorationOptions: CakeDecorationOption[] = [
  {
    id: "topo",
    label: "Topo de bolo",
    prices: { mini: 0, p: 0, m: 0, g: 0, gg: 0 },
  },
  {
    id: "flores",
    label: "Flores naturais",
    prices: { mini: 10, p: 12, m: 15, g: 20, gg: 25 },
    requires48h: true,
  },
  {
    id: "papel-topo",
    label: "Papel de arroz no topo do bolo",
    prices: { mini: 10, p: 10, m: 10, g: 10, gg: 10 },
    requires48h: true,
  },
  {
    id: "papel-lateral",
    label: "Papel de arroz na lateral do bolo",
    prices: { mini: 15, p: 20, m: 30, g: 38, gg: 45 },
    requires48h: true,
  },
  {
    id: "frutas-topo",
    label: "Frutas no topo do bolo",
    prices: { mini: 10, p: 12, m: 18, g: 25, gg: 30 },
    requires48h: true,
  },
  {
    id: "avaliar",
    label: "Outra decoração — sob avaliação",
    prices: { mini: 0, p: 0, m: 0, g: 0, gg: 0 },
    requires48h: true,
  },
];


export const wrapperOptions = [
  { label: "Branca — sem adicional", value: "Branca", fee: 0 },
  { label: "Kraft + R$ 1,00", value: "Kraft", fee: 1 },
  { label: "Chocolate + R$ 1,00", value: "Chocolate", fee: 1 },
  { label: "Preto + R$ 1,00", value: "Preto", fee: 1 },
  { label: "Azul Marinho + R$ 1,00", value: "Azul Marinho", fee: 1 },
  { label: "Azul Royal + R$ 1,00", value: "Azul Royal", fee: 1 },
  { label: "Azul Tiffany + R$ 1,00", value: "Azul Tiffany", fee: 1 },
  { label: "Azul Bebê + R$ 1,00", value: "Azul Bebê", fee: 1 },
  { label: "Verde Claro + R$ 1,00", value: "Verde Claro", fee: 1 },
  { label: "Verde Escuro + R$ 1,00", value: "Verde Escuro", fee: 1 },
  { label: "Marsala + R$ 1,00", value: "Marsala", fee: 1 },
  { label: "Vermelho + R$ 1,00", value: "Vermelho", fee: 1 },
  { label: "Pink + R$ 1,00", value: "Pink", fee: 1 },
  { label: "Rosa Goiaba + R$ 1,00", value: "Rosa Goiaba", fee: 1 },
  { label: "Rosa Bebê + R$ 1,00", value: "Rosa Bebê", fee: 1 },
  { label: "Lilás + R$ 1,00", value: "Lilás", fee: 1 },
  { label: "Roxo + R$ 1,00", value: "Roxo", fee: 1 },
  { label: "Creme + R$ 1,00", value: "Creme", fee: 1 },
  { label: "Pêssego + R$ 1,00", value: "Pêssego", fee: 1 },
  { label: "Laranja + R$ 1,00", value: "Laranja", fee: 1 },
  { label: "Amarelo + R$ 1,00", value: "Amarelo", fee: 1 },
  { label: "Acetato + R$ 2,00", value: "Acetato", fee: 2 },
];
