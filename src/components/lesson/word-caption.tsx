import type { CurrentWord } from "@/lib/current-word";
import { cn } from "@/lib/utils";

/**
 * The word being taught, in writing. The English keeps its space from the
 * start, so the Spanish does not move when it appears.
 */
export function WordCaption({
  word: { entry, meaningSaid },
  className,
}: {
  word: CurrentWord;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center gap-2 text-center", className)}>
      <p
        lang="es"
        className="max-w-[16ch] font-display text-display wrap-break-word"
      >
        {entry.es}
      </p>
      <p className={cn("text-heading", !meaningSaid && "invisible")}>
        {entry.en}
      </p>
    </div>
  );
}
