import React from "react";
import { MoreHorizontal, MoreVertical } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type RowMoreIcon = "horizontal" | "vertical";

interface RowMoreProps {
  children: React.ReactNode;
  align?: React.ComponentProps<typeof DropdownMenuContent>["align"];
  side?: React.ComponentProps<typeof DropdownMenuContent>["side"];
  ariaLabel?: string;
  triggerTestId?: string;
  className?: string;
  contentClassName?: string;
  icon?: RowMoreIcon;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}

export default function RowMore({
  children,
  align = "end",
  side,
  ariaLabel = "More actions",
  triggerTestId,
  className,
  contentClassName,
  icon = "horizontal",
  variant = "ghost",
  size = "icon",
}: Readonly<RowMoreProps>) {
  const Icon = icon === "vertical" ? MoreVertical : MoreHorizontal;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size={size}
          className={className}
          aria-label={ariaLabel}
          data-testid={triggerTestId}
        >
          <Icon className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side={side} className={contentClassName}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
