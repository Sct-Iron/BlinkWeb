import { useEffect } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { WorkspaceIcon } from '../../app/workspaceIcons'
import './success-toast.css'

interface SuccessToastProps {
  notice: { id: string; message: string } | null
  onDismiss: (id: string) => void
}

export function SuccessToast({ notice, onDismiss }: SuccessToastProps) {
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (!notice) return undefined
    const timeout = window.setTimeout(() => onDismiss(notice.id), 5000)
    return () => window.clearTimeout(timeout)
  }, [notice, onDismiss])

  return (
    <AnimatePresence mode="wait">
      {notice && (
        <motion.div
          key={notice.id}
          className="success-toast"
          role="status"
          aria-live="polite"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: reduceMotion ? 0.12 : 0.2, ease: 'easeOut' }}
        >
          <span className="success-toast-icon" aria-hidden="true"><WorkspaceIcon name="check" size={18} /></span>
          <span className="success-toast-message">{notice.message}</span>
          <button type="button" className="success-toast-dismiss" onClick={() => onDismiss(notice.id)} aria-label="Dismiss notification">
            <WorkspaceIcon name="x" size={16} />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
