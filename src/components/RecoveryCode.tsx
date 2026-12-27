'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'

/** Makes a new code each time; the one before it stops working. */
export function RecoveryCode({ auto }: { auto?: boolean }) {
  const [code, setCode] = useState<string | null>(null), [error, setError] = useState(false)
  const started = useRef(false)
  const make = useCallback(async () => { const { data } = await supabase.rpc('new_recovery_code'); setError(!data); setCode(data ?? null) }, [])
  useEffect(() => { if (auto && !started.current) { started.current = true; make() } }, [auto, make])
  return (
    <div>
      {code && <p className="select-all rounded-2xl border-2 border-dashed border-[#8f70d6] bg-white p-4 text-center font-mono text-lg font-bold tracking-wider">{code.match(/.{5}/g)!.join('-')}</p>}
      {error && <p role="alert">We couldn’t make a code just now.</p>}
      {(!auto || error) && <button className="btn btn-quiet mt-2" onClick={make}>{code || error ? 'Make another' : 'Make a new recovery code'}</button>}
    </div>
  )
}
