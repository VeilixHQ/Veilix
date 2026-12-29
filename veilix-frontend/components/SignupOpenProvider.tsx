'use client'

import { createContext, type ReactNode } from 'react'

export const SignupOpenContext = createContext(false)

export function SignupOpenProvider({ open, children }: { open: boolean; children: ReactNode }) {
  return <SignupOpenContext value={open}>{children}</SignupOpenContext>
}
