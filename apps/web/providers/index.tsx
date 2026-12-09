'use client'

import * as React from 'react'
import { QueryProvider } from './QueryProvider'
import { AuthProvider } from './AuthProvider'

export function AppProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryProvider>
      <AuthProvider>{children}</AuthProvider>
    </QueryProvider>
  )
}

export { useAuth } from './AuthProvider'
export { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
