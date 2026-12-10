import { useId } from "react";
import { Bell } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNotifications } from "@/lib/NotificationsProvider";
import { cn } from "@/lib/utils";

const BADGE_CAP = 99;

/**
 * Header bell with the unread count and a live-connection dot. The dot's colour is never the
 * only signal: the tooltip and a visually hidden line both say whether notifications are live.
 */
export function NotificationBell() {
  const { unreadCount, status, setPanelOpen } = useNotifications();
  const statusId = useId();
  const live = status === "connected";
  const statusText = live ? "Live notifications on" : "Reconnecting...";
  const badgeText = unreadCount > BADGE_CAP ? `${BADGE_CAP}+` : String(unreadCount);

  return (
    <>
      <span id={statusId} className="sr-only">
        {statusText}
      </span>
      <Tooltip>
        <TooltipTrigger
          aria-label={`Notifications, ${unreadCount} unread`}
          aria-describedby={statusId}
          onClick={() => setPanelOpen(true)}
          className={cn(buttonVariants({ variant: "ghost", size: "icon", className: "relative" }))}
        >
          <Bell aria-hidden="true" />
          {unreadCount > 0 ? (
            <Badge aria-hidden="true" className="absolute -top-1 -right-1 justify-center">
              {badgeText}
            </Badge>
          ) : null}
          <span
            aria-hidden="true"
            className={cn(
              "absolute right-1 bottom-1 size-2 rounded-full ring-2 ring-background",
              live ? "bg-green-600" : "bg-amber-500",
            )}
          />
        </TooltipTrigger>
        <TooltipContent>{statusText}</TooltipContent>
      </Tooltip>
    </>
  );
}
