import { useEffect, useState } from 'react'

/** One clock per card or group; headers and expanded bodies share its value. */
export function useToolClock(running: boolean): number {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        if (!running) return
        setNow(Date.now())
        const timer = setInterval(() => setNow(Date.now()), 1000)
        return () => clearInterval(timer)
    }, [running])
    return now
}
