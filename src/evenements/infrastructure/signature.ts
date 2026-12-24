import { createHmac } from 'crypto';

/** `X-RCHC-Signature` : HMAC-SHA256 de `<horodatage>.<corps brut>`. */
export function signer(
  secret: string,
  horodatage: number,
  corpsBrut: string,
): string {
  const hmac = createHmac('sha256', secret)
    .update(`${horodatage}.${corpsBrut}`)
    .digest('hex');
  return `sha256=${hmac}`;
}
