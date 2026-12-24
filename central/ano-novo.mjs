import { natalPrice } from './natal-prices.mjs';

// As sobremesas e os valores são os mesmos da coleção de Natal.
const sizes = ['P · 850 g', 'M · 1,7 kg'];
export const anoNovoDesserts = [
  ['sensacao-de-morango', 'Sensação de Morango', 'Massa de chocolate, brigadeiro de Ninho, morangos frescos e brigadeiro de chocolate.'],
  ['bombom-de-uva', 'Bombom de Uva', 'Brigadeiro de Ninho, uvas verdes sem sementes e ganache de chocolate.'],
  ['trufada-de-maracuja', 'Trufada de Maracujá', 'Massa de chocolate, brigadeiro de chocolate e mousse de maracujá.'],
  ['torta-de-limao', 'Torta de Limão', 'Camadas de biscoito maisena, mousse de limão e ganache de chocolate.'],
  ['banoffee', 'Banoffee', 'Biscoito triturado, doce de leite, bananas frescas, chantilly e canela.'],
].map(([slug, name, description]) => ({
  id: 'ano-novo-' + slug,
  name,
  orderName: 'Ano Novo · ' + name,
  description,
  image: '/assets/natal/' + slug + '.webp',
  options: sizes.map(label => {
    const price = natalPrice(name, label);
    if (typeof price !== 'number' || price <= 0) throw new Error('Preço de sobremesa indisponível: ' + name);
    return {label, price};
  }),
}));

export function anoNovoPrice(id, name, variant) {
  const dessert = anoNovoDesserts.find(d => d.id === id && d.orderName === name);
  return dessert?.options.find(option => option.label === variant)?.price ?? null;
}
