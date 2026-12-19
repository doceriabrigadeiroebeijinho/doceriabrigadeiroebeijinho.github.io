import type { Metadata } from 'next';
import BoutiquePageHeader from '../components/BoutiquePageHeader';
import FreightCalculator from '../components/FreightCalculator';

export const metadata: Metadata = {
  title: 'Consultar taxa de entrega | Doceria Brigadeiro & Beijinho',
  description: 'Consulte a taxa de entrega da doceria pelo CEP e número do imóvel, sem precisar montar uma encomenda.',
};

export default function FretePage() {
  return <>
    <BoutiquePageHeader/>
    <main className="freight-page"><FreightCalculator/></main>
  </>;
}
