export type FreightResult = {
  fee: number;
  locatedAddress: string;
  approximate: boolean;
};

type FreightInput = { cep: string; number: string } | { address: string };
type Json = Record<string, unknown>;

export const formatFreight = (fee: number) => new Intl.NumberFormat('pt-BR', {
  style: 'currency', currency: 'BRL',
}).format(fee);

export const freightMessage = (fee: number) => `A taxa de entrega para esse endereço fica em ${formatFreight(fee)}.`;

export function normalizeCep(value: string) {
  return value.replace(/\D/g, '').slice(0, 8);
}

async function readResponse(response: Response, fallback: string): Promise<Json> {
  const data = await response.json() as Json;
  if (!data || typeof data !== 'object' || !response.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : fallback);
  }
  return data;
}

// Uses the checkout's existing CEP and shipping routes instead of duplicating tariff logic.
export async function requestFreight(input: FreightInput, request: typeof fetch = fetch): Promise<FreightResult> {
  let body: Json;
  if ('address' in input) {
    const address = input.address.trim();
    if (!address || address.length > 500) throw new Error('Informe o endereço completo, incluindo número, bairro e cidade.');
    body = { address };
  } else {
    const cep = input.cep.replace(/\D/g, '');
    const number = input.number.trim();
    if (!/^\d{8}$/.test(cep) || !number || number.length > 30) throw new Error('Informe um CEP válido e o número do imóvel.');
    const data = await readResponse(await request(`/api/cep?cep=${cep}`, { cache: 'no-store' }), 'Não foi possível localizar o CEP.');
    if (typeof data.street !== 'string' || !data.street.trim() || typeof data.city !== 'string' || !data.city.trim() || typeof data.state !== 'string' || !data.state.trim()) {
      throw new Error('Não foi possível localizar a rua pelo CEP. Fale com a equipe para conferir o endereço.');
    }
    body = { cep, number, street: data.street, neighborhood: typeof data.neighborhood === 'string' ? data.neighborhood : '', city: data.city, state: data.state,
      latitude: typeof data.latitude === 'number' && Number.isFinite(data.latitude) ? data.latitude : null,
      longitude: typeof data.longitude === 'number' && Number.isFinite(data.longitude) ? data.longitude : null };
  }
  const quote = await readResponse(await request('/api/shipping', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store',
  }), 'Não foi possível calcular a entrega.');
  if (typeof quote.fee !== 'number' || !Number.isFinite(quote.fee) || quote.fee < 0 || typeof quote.locatedAddress !== 'string' || !quote.locatedAddress.trim()) {
    throw new Error('Não foi possível confirmar o valor da entrega. Tente novamente ou fale com a equipe.');
  }
  return { fee: quote.fee, locatedAddress: quote.locatedAddress, approximate: quote.approximate !== false };
}
