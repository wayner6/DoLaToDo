import type { TaskPriority } from "@dolatodo/core";
import { StarFilledIcon, StarOutlineIcon } from "./icons";

interface StarRatingProps {
  value: TaskPriority;
  onChange: (next: TaskPriority) => void;
  size?: number;
  compact?: boolean;
  ariaLabel?: string;
}

const STARS: readonly TaskPriority[] = [1, 2, 3, 4, 5];

export function StarRating({
  value,
  onChange,
  size = 13,
  compact = false,
  ariaLabel = "Priority",
}: StarRatingProps) {
  return (
    <div
      className={`star-rating ${compact ? "compact" : ""} ${value > 0 ? "has-value" : ""}`}
      role="radiogroup"
      aria-label={ariaLabel}
      onClick={(e) => e.stopPropagation()}
    >
      {STARS.map((n) => {
        const filled = n <= value;
        return (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} ★`}
            title={`${n} ★`}
            className={`star-rating-btn ${filled ? "filled" : ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onChange(value === n ? 0 : n);
            }}
          >
            {filled ? (
              <StarFilledIcon size={size} />
            ) : (
              <StarOutlineIcon size={size} strokeWidth={1.7} />
            )}
          </button>
        );
      })}
    </div>
  );
}
