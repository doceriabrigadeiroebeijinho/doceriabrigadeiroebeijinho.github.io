const ORDER_DEADLINE = Date.parse("2026-12-18T18:00:00-03:00");

export const ORDER_DEADLINE_LABEL = "18/12/2026 às 18h (horário de Belo Horizonte)";
export const ORDERS_CLOSED_MESSAGE = `As encomendas de Natal encerraram em ${ORDER_DEADLINE_LABEL}.`;

export function ordersClosed(now = Date.now()) {
  return now >= ORDER_DEADLINE;
}
