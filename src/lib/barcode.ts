export function normalizeGtin(barcode:string):string|null{
 if(!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(barcode))return null;
 const digits=[...barcode].map(Number);const sum=digits.slice(0,-1).reverse().reduce((n,d,i)=>n+d*(i%2?1:3),0);
 if((10-sum%10)%10!==digits.at(-1))return null;
 const gtin=barcode.padStart(14,'0');return /^0+$/.test(gtin)||gtin.startsWith('02')?null:gtin;
}
