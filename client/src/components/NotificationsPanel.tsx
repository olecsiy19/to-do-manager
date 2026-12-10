import { BellOff, CalendarDays, Check, CircleAlert, CheckCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { DUE_TONE_CLASSES } from "@/components/TaskRow";
import { EmptyState } from "@/components/EmptyState";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { dueLabelFromDays } from "@/lib/dates";
import { useNotifications } from "@/lib/NotificationsProvider";
import { typeLabel } from "@/lib/notificationText";
import { cn } from "@/lib/utils";
import type { Notification, NotificationType } from "@/lib/wsMessages";

const TYPE_ORDER: NotificationType[] = ["overdue", "due_soon"];

const INTERVAL_OPTIONS = [
  { seconds: 15, label: "15 s" },
  { seconds: 30, label: "30 s" },
  { seconds: 60, label: "1 min" },
  { seconds: 300, label: "5 min" },
] as const;

function toggleType(types: NotificationType[], type: NotificationType): NotificationType[] {
  const enabled = types.includes(type) ? types.filter((t) => t !== type) : [...types, type];
  return TYPE_ORDER.filter((t) => enabled.includes(t));
}

interface NotificationRowProps {
  item: Notification;
  onOpen: () => void;
  onRead: () => void;
}

function NotificationRow({ item, onOpen, onRead }: NotificationRowProps) {
  const label = dueLabelFromDays(item.daysUntilDue);
  const DueIcon = item.type === "overdue" ? CircleAlert : CalendarDays;

  return (
    <li className="flex items-start gap-2 rounded-lg border border-border p-3 transition-colors hover:bg-muted/50">
      <Link
        to={`/lists/${item.listId}`}
        onClick={onOpen}
        className="min-w-0 flex-1 rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
      >
        <span className="block text-xs break-words text-muted-foreground">{item.listName}</span>
        <span className="mt-0.5 block text-sm font-medium break-words text-foreground">
          {item.title}
        </span>
        <span
          className={cn("mt-1 inline-flex items-center gap-1 text-xs", DUE_TONE_CLASSES[label.tone])}
        >
          <DueIcon aria-hidden="true" className="size-3.5 shrink-0" />
          {label.text}
        </span>
      </Link>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Mark ${item.title} as read`}
        onClick={onRead}
      >
        <Check aria-hidden="true" />
      </Button>
    </li>
  );
}

interface GroupProps {
  type: NotificationType;
  items: Notification[];
  onOpen: () => void;
  onRead: (id: string) => void;
}

function NotificationGroup({ type, items, onOpen, onRead }: GroupProps) {
  const headingId = `notifications-group-${type}`;
  return (
    <section aria-labelledby={headingId}>
      <h3 id={headingId} className="mb-2 text-xs font-medium text-muted-foreground">
        {typeLabel(type)}
      </h3>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <NotificationRow
            key={item.id}
            item={item}
            onOpen={onOpen}
            onRead={() => onRead(item.id)}
          />
        ))}
      </ul>
    </section>
  );
}

/** Right-hand sheet with the overdue and due-soon list, settings, and mark-as-read. */
export function NotificationsPanel() {
  const { items, status, loaded, preferences, setPreferences, ackIds, ackAll, panelOpen, setPanelOpen } =
    useNotifications();

  const overdue = items.filter((item) => item.type === "overdue");
  const dueSoon = items.filter((item) => item.type === "due_soon");
  const bothOff = preferences.types.length === 0;
  const interval = INTERVAL_OPTIONS.find((option) => option.seconds === preferences.intervalSec);
  const closePanel = () => setPanelOpen(false);

  return (
    <Sheet open={panelOpen} onOpenChange={setPanelOpen}>
      <SheetContent side="right" className="!w-full">
        <div className="flex items-center justify-between gap-2 pt-4 pr-12 pl-4">
          <SheetTitle className="text-lg font-semibold">Notifications</SheetTitle>
          <Button variant="ghost" size="sm" disabled={items.length === 0} onClick={() => ackAll()}>
            Mark all as read
          </Button>
        </div>

        {status === "reconnecting" ? (
          <p role="status" className="mx-4 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            Reconnecting...
          </p>
        ) : null}

        <section
          aria-label="Notification settings"
          className="flex flex-col gap-3 border-b border-border px-4 pb-4"
        >
          <div className="flex flex-wrap gap-2">
            {TYPE_ORDER.map((type) => {
              const on = preferences.types.includes(type);
              return (
                <Button
                  key={type}
                  size="sm"
                  variant={on ? "default" : "outline"}
                  aria-pressed={on}
                  onClick={() => setPreferences({ types: toggleType(preferences.types, type) })}
                >
                  {typeLabel(type)}
                </Button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="notifications-interval">Check every</Label>
            <Select
              value={String(preferences.intervalSec)}
              onValueChange={(value) => {
                const option = INTERVAL_OPTIONS.find((o) => String(o.seconds) === value);
                if (option && option.seconds !== preferences.intervalSec) {
                  setPreferences({ intervalSec: option.seconds });
                }
              }}
            >
              <SelectTrigger id="notifications-interval" size="sm">
                <span>{interval?.label ?? ""}</span>
              </SelectTrigger>
              <SelectContent>
                {INTERVAL_OPTIONS.map((option) => (
                  <SelectItem key={option.seconds} value={String(option.seconds)}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </section>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pb-6">
          {!loaded ? (
            <div role="status" aria-label="Loading notifications" className="flex flex-col gap-2">
              {[0, 1, 2].map((row) => (
                <Skeleton key={row} className="h-16 w-full rounded-lg" />
              ))}
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={bothOff ? BellOff : CheckCheck}
              title="You're all caught up"
              hint={
                bothOff
                  ? "All notification types are turned off"
                  : "Overdue and due-soon tasks will show up here"
              }
            />
          ) : (
            <>
              {overdue.length > 0 ? (
                <NotificationGroup
                  type="overdue"
                  items={overdue}
                  onOpen={closePanel}
                  onRead={(id) => ackIds([id])}
                />
              ) : null}
              {dueSoon.length > 0 ? (
                <NotificationGroup
                  type="due_soon"
                  items={dueSoon}
                  onOpen={closePanel}
                  onRead={(id) => ackIds([id])}
                />
              ) : null}
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
