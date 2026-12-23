import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

const ALGORITMO = 'aes-256-gcm';
const LARGO_IV = 12;
const LARGO_MARCA = 16;

// Cifra los datos que hay que poder leer de nuevo, a diferencia de una
// contraseña: con una copia de la base sola no alcanza para usarlos.
export function crearCifrador(clave: string) {
  const derivar = (uso: string) =>
    Buffer.from(hkdfSync('sha256', clave, '', uso, 32));
  const claveCifrado = derivar('dos-pasos:cifrado');
  const claveHash = derivar('dos-pasos:hash');

  return {
    cifrar(texto: string) {
      const iv = randomBytes(LARGO_IV);
      const cifrador = createCipheriv(ALGORITMO, claveCifrado, iv);
      const datos = Buffer.concat([cifrador.update(texto), cifrador.final()]);
      return Buffer.concat([iv, cifrador.getAuthTag(), datos]).toString(
        'base64',
      );
    },
    descifrar(valor: string) {
      const bytes = Buffer.from(valor, 'base64');
      const inicioDatos = LARGO_IV + LARGO_MARCA;
      const descifrador = createDecipheriv(
        ALGORITMO,
        claveCifrado,
        bytes.subarray(0, LARGO_IV),
        { authTagLength: LARGO_MARCA },
      );
      descifrador.setAuthTag(bytes.subarray(LARGO_IV, inicioDatos));
      return Buffer.concat([
        descifrador.update(bytes.subarray(inicioDatos)),
        descifrador.final(),
      ]).toString();
    },
    // Con clave, porque un código corto se podría adivinar desde un hash común.
    hash: (texto: string) =>
      createHmac('sha256', claveHash).update(texto).digest('hex'),
  };
}
