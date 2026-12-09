import type { ReactNode } from "react";
import { ClipboardList, Info, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { StatusBadge, type TaskStatus } from "@/components/StatusBadge";
import { PriorityBadge, type TaskPriority } from "@/components/PriorityBadge";
import { EmptyState } from "@/components/EmptyState";

const STATUSES: TaskStatus[] = ["todo", "in_progress", "done"];
const PRIORITIES: TaskPriority[] = ["low", "medium", "high"];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t border-border pt-6">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

export function Styleguide() {
  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-8 px-4 py-6 md:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-foreground">Styleguide</h1>
        <p className="text-xs text-muted-foreground">Source of truth for DESIGN.md tokens.</p>
      </header>

      <Section title="Typography">
        <div className="flex flex-col gap-2">
          <h1 className="text-2xl font-semibold text-foreground">Heading 1 · 24 / 600</h1>
          <h2 className="text-lg font-semibold text-foreground">Heading 2 · 18 / 600</h2>
          <p className="text-sm text-foreground">Body · 14 / 400. Tasks are the core of the app.</p>
          <p className="text-xs text-muted-foreground">Caption · 12 / 400. Due today, updated 2m ago.</p>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm">Small</Button>
          <Button size="default">Default size</Button>
          <Button size="lg">Large</Button>
          <Button disabled>Disabled</Button>
          <Button variant="outline" disabled>
            Disabled outline
          </Button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button>
            <Plus aria-hidden="true" />
            New task
          </Button>
          <Button variant="outline">
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
          <Button variant="ghost" size="icon" aria-label="Add task">
            <Plus aria-hidden="true" />
          </Button>
        </div>
      </Section>

      <Section title="Form controls">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="sg-title">Title</Label>
            <Input id="sg-title" placeholder="What needs doing?" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sg-title-error">Title (error)</Label>
            <Input id="sg-title-error" aria-invalid="true" defaultValue="" />
            <p className="text-xs text-destructive">Title is required.</p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="sg-disabled">Disabled</Label>
            <Input id="sg-disabled" disabled defaultValue="Read only" />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Priority</Label>
            <Select defaultValue="medium">
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="sg-notes">Notes</Label>
            <Textarea id="sg-notes" placeholder="Optional details" />
          </div>
          <div className="flex flex-col gap-2 md:col-span-2">
            <Label htmlFor="sg-notes-error">Notes (error)</Label>
            <Textarea id="sg-notes-error" aria-invalid="true" defaultValue="" />
            <p className="text-xs text-destructive">Notes are too long.</p>
          </div>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          {STATUSES.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {PRIORITIES.map((priority) => (
            <PriorityBadge key={priority} priority={priority} />
          ))}
        </div>
      </Section>

      <Section title="Overlays and menus">
        <div className="flex flex-wrap items-center gap-2">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Open dialog</DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete list?</DialogTitle>
                <DialogDescription>Its tasks will be deleted too.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                <DialogClose render={<Button variant="destructive" />}>Delete</DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>Open sheet</SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Lists</SheetTitle>
                <SheetDescription>Navigation drawer used below 768px.</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>Actions</DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Task</DropdownMenuLabel>
              <DropdownMenuItem>Edit</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Delete</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="About badges" />}>
              <Info aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent>Colors follow DESIGN.md</TooltipContent>
          </Tooltip>
        </div>
      </Section>

      <Section title="Toast">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => toast("Task saved", { description: "Moved to In Progress." })}
          >
            Show toast
          </Button>
          <Button variant="outline" onClick={() => toast.success("List created")}>
            Success toast
          </Button>
        </div>
      </Section>

      <Section title="Loading skeleton">
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-5 w-16" />
            </div>
          ))}
        </div>
      </Section>

      <Section title="Empty state">
        <EmptyState
          icon={ClipboardList}
          title="No tasks yet"
          hint="Add your first task to start planning your day."
          action={
            <Button>
              <Plus aria-hidden="true" />
              New task
            </Button>
          }
        />
      </Section>
    </main>
  );
}
