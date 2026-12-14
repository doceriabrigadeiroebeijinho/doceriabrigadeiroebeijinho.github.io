// Preserva o cálculo de sinal usado pelo servidor. O saldo absorve apenas o arredondamento.
export function splitAmount(value){
 const totalCents=Math.round(value*100);
 const depositCents=Math.round(value*0.6*100);
 return {totalCents,depositCents,balanceCents:totalCents-depositCents};
}
