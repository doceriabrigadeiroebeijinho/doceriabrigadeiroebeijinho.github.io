// Única fonte dos preços usados pela compra e validação de Natal.
const variants={
 'Chocotone Dois Amores':{'Grande · 580 g':82.90},
 'Chocotone Ninho com Nutella':{'Grande · 580 g':92.90},
 'Chocotone Ferrero Rocher':{'Grande · 580 g':102.90},
 'Chocotone Kinder':{'Grande · 580 g':102.90},
 'Mini chocotones':Object.fromEntries(['Dois Amores','Ninho com Nutella','Ferrero Rocher','Kinder'].map(x=>[x+' · 120 g',37.90])),
 'Sensação de Morango':{'P · 850 g':92.90,'M · 1,7 kg':154.90},
 'Bombom de Uva':{'P · 850 g':92.90,'M · 1,7 kg':154.90},
 'Trufada de Maracujá':{'P · 850 g':82.90,'M · 1,7 kg':133.90},
 'Torta de Limão':{'P · 850 g':82.90,'M · 1,7 kg':133.90},
 'Banoffee':{'P · 850 g':82.90,'M · 1,7 kg':133.90},
 'Card Doce Natal':{'Unidade':6.90},
 'Caixa Mimo':{'Brigadeiro':20.90,'Ninho':20.90,'Brigadeiro e Ninho':20.90},
 'Caixa Encanto':{'Brigadeiro':26.90,'Ninho':26.90,'Brigadeiro e Ninho':26.90},
 'Caixa Árvore de Natal':{'Unidade':22.90},
 'Chocotone Bites':{'Unidade':20.90},
 'Caixa Mix Premium':{'Unidade':102.90},
};
export function natalPrice(name,variant){
 return Object.hasOwn(variants,name)&&Object.hasOwn(variants[name],variant)?variants[name][variant]:null;
}
