import { RhythmArt } from "@/components/brand/rhythm-art";
import { lessonCover } from "@/lib/rhythm";
import { cn } from "@/lib/utils";

/** Square thumbnail of a lesson's sleeve for the track list. */
export function LessonCover({
  index,
  className,
}: {
  index: number;
  className?: string;
}) {
  const { sleeve, rhythm } = lessonCover(index);
  return (
    <span
      data-sleeve={sleeve}
      aria-hidden
      className={cn(
        "grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-background",
        className,
      )}
    >
      <RhythmArt rhythm={rhythm} compact className="size-13" />
    </span>
  );
}
