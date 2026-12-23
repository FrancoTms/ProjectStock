import { crearFormato } from '@/lib/formato'

// Con la hora del dispositivo, para el panel interno de StockAI. Las pantallas de
// la empresa usan useFormato(), que respeta su zona horaria (HU-01-19).
export const formatearFecha = crearFormato().fecha
