import { ValidateBy } from 'class-validator';
import { esCuitValido } from './cuit.js';

export const EsCuit = () =>
  ValidateBy({
    name: 'esCuit',
    validator: {
      validate: (valor: unknown) =>
        typeof valor === 'string' && esCuitValido(valor),
      defaultMessage: () =>
        'El CUIT no es válido: revisá los 11 números y el dígito verificador',
    },
  });
