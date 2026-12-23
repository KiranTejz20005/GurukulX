import { useMutation, useQueryClient } from "@tanstack/react-query"
import { api } from "@/lib/api"
import { useAuth } from "@/providers/AuthProvider"

/** Sends the confirmation email again. If the address turns out to be confirmed already, the app is told. */
export function useResendVerification() {
  const qc = useQueryClient()
  const { updateSession } = useAuth()
  return useMutation({
    mutationFn: api.account.resendVerification,
    onSuccess: (r) => {
      if (!r.alreadyVerified) return
      updateSession({ user: { emailVerified: true } })
      void qc.invalidateQueries({ queryKey: ["account"] })
    },
  })
}
