// Igual que backend/src/empresas/cuit.ts: el backend vuelve a validarlo.
const PREFIJOS = ['20', '23', '24', '25', '26', '27', '30', '33', '34']
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2]

export function esCuitValido(cuit: string) {
  const digitos = cuit.replace(/[\s.-]/g, '')
  if (!/^\d{11}$/.test(digitos)) return false
  if (!PREFIJOS.includes(digitos.slice(0, 2))) return false
  const suma = PESOS.reduce((total, peso, i) => total + peso * Number(digitos[i]), 0)
  const resto = 11 - (suma % 11)
  const verificador = resto === 11 ? 0 : resto
  return verificador !== 10 && verificador === Number(digitos[10])
}
