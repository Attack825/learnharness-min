import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** shadcn's class merger — the one helper every ui/ component expects. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
