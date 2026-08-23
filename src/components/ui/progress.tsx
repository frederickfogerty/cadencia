import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import * as React from "react"

import { cn } from "@/lib/utils"

type ProgressRootProps = React.ComponentProps<typeof ProgressPrimitive.Root>

/**
 * Determinate/indeterminate progress bar (base-ui Progress parts wrapped
 * shadcn-style). Colors, radius, and motion come from globals.css tokens;
 * base-ui drives the indicator width and the ARIA value semantics.
 *
 * Motion tokens (--duration-*, --ease-*) live outside @theme, so they are
 * referenced as arbitrary values here rather than invented utilities.
 */
function Progress({
  className,
  value,
  max,
  getAriaValueText,
  children,
  ...props
}: ProgressRootProps) {
  return (
    <ProgressPrimitive.Root
      className={cn("flex w-full items-center gap-base", className)}
      getAriaValueText={getAriaValueText}
      max={max}
      value={value}
      {...props}
    >
      {children ?? (
        <ProgressPrimitive.Track className="h-1.5 w-full overflow-hidden rounded-xs bg-muted">
          <ProgressPrimitive.Indicator className="h-full rounded-xs bg-primary transition-[width] [transition-duration:var(--duration-base)] [transition-timing-function:var(--ease-default)]" />
        </ProgressPrimitive.Track>
      )}
    </ProgressPrimitive.Root>
  )
}

export { Progress, type ProgressRootProps }
