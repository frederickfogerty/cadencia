import { ArrowLeft } from "@phosphor-icons/react";
import { Link } from "wouter";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Round back control used in the top-left corner of every inner page. */
export function BackButton({ label = "Back to lessons" }: { label?: string }) {
  return (
    <Link
      href="/"
      aria-label={label}
      className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "-ml-2")}
    >
      <ArrowLeft weight="bold" aria-hidden />
    </Link>
  );
}
