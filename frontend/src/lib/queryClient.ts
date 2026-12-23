import { QueryClient } from '@tanstack/react-query'

// Único para toda la app: también lo usa el cliente de la API.
export const queryClient = new QueryClient()
