import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { signOutAdmin } from '@/lib/admin/session'

/** Signs out once, however often the button is pressed, and says while it is under way. */
export function useSignOut() {
  const router = useRouter()
  const [signingOut, setSigningOut] = useState(false)

  const signOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await signOutAdmin(router)
    } finally {
      setSigningOut(false)
    }
  }

  return { signingOut, signOut }
}
