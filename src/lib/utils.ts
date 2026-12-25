import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/**
 * tailwind-merge does not know the type roles in globals.css. Left alone it
 * reads `text-heading` as a colour and drops the real colour next to it.
 */
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      text: ["poster", "display", "title", "heading", "body", "label"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
