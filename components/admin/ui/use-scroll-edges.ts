import * as React from 'react'

/** Marks which ends of a scroller have more to show, for the `scroll-edges` fade. */
function markEdges(scroller: HTMLElement, axis: 'x' | 'y') {
  const [position, hidden] =
    axis === 'x'
      ? [scroller.scrollLeft, scroller.scrollWidth - scroller.clientWidth]
      : [scroller.scrollTop, scroller.scrollHeight - scroller.clientHeight]
  scroller.toggleAttribute('data-more-start', position > 1)
  scroller.toggleAttribute('data-more-end', position < hidden - 1)
}

/** Keeps the fade of a `scroll-edges` element right as it scrolls, resizes or changes. */
export function useScrollEdges(ref: React.RefObject<HTMLElement | null>, axis: 'x' | 'y') {
  // After every render: new content changes what is hidden without resizing the scroller.
  React.useEffect(() => {
    if (ref.current) markEdges(ref.current, axis)
  })

  React.useEffect(() => {
    const scroller = ref.current
    if (!scroller) return
    const update = () => markEdges(scroller, axis)
    scroller.addEventListener('scroll', update, { passive: true })
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [ref, axis])
}
