import { useCallback, useLayoutEffect, useRef } from 'react'

// A function that stays the same between redraws, yet always runs the latest
// version of `callback` (with the latest state). Handing a table the same
// function every time lets its rows skip redrawing when nothing about them
// changed (React.memo compares the props they get, functions included).
export function useStableCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(callback)
  useLayoutEffect(() => {
    latest.current = callback
  })
  return useCallback((...args: Args) => latest.current(...args), [])
}
