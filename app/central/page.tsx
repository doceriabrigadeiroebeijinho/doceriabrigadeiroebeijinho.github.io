import type {Metadata} from 'next';
import Panel from './Panel';
import './central.css';

export const metadata:Metadata={title:'Central de encomendas | Brigadeiro & Beijinho',robots:{index:false,follow:false}};
export default function Central(){return <Panel/>;}
