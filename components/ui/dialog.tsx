import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'
import type { DialogProps } from '@/types/type'

export function Dialog({ title, children, close }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={close}
      onClick={(event) => {
        if (event.target === ref.current) close()
      }}
    >
      <div className="sheet">
        <button className="close" onClick={close} aria-label="Close">
          <X size={19} />
        </button>
        <h2 id="dialog-title">{title}</h2>
        {children}
      </div>
    </dialog>
  )
}
