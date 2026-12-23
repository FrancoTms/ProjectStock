// CUIT/CUIL de AFIP/ARCA: 11 dígitos, prefijo de tipo y dígito verificador.
const PREFIJOS = ['20', '23', '24', '25', '26', '27', '30', '33', '34'];
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

export const soloDigitos = (cuit: string) => cuit.replace(/[\s.-]/g, '');

export function esCuitValido(cuit: string) {
  const digitos = soloDigitos(cuit);
  if (!/^\d{11}$/.test(digitos)) return false;
  if (!PREFIJOS.includes(digitos.slice(0, 2))) return false;
  const suma = PESOS.reduce(
    (total, peso, i) => total + peso * Number(digitos[i]),
    0,
  );
  const resto = 11 - (suma % 11);
  const verificador = resto === 11 ? 0 : resto;
  // Con 10 AFIP cambia el prefijo: ese número no es un CUIT válido.
  return verificador !== 10 && verificador === Number(digitos[10]);
}

// Se guarda como 20-12345678-9.
export const formatearCuit = (cuit: string) => {
  const d = soloDigitos(cuit);
  return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
};
