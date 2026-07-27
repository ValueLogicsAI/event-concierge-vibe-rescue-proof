import { useMemo, useState } from "react";
import { useEffect } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Calendar, Clock, MapPin, Plus, Search, MoreHorizontal, Eye, Pencil, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { downloadCSV } from "@/lib/csv";

type Activity = { id: number; title: string; description: string; date: string; time: string; location: string; category: string; attendees: number };

const seed: Activity[] = [];
// Gate 6B.2: mount-time live loading is not achievable within this boundary's
// approved span -- see EVENT_CONCIERGE_GATE6B2_LIVE_BINDING_PLAN_v1.0.md §2.1.
// Mutations below round-trip through the real, generated activities adapter
// (src/generated/api/activities.ts).

const categories = ["Hospitality", "Sports", "Dining", "VIP", "Workshop"];
const categoryColors: Record<string, string> = {
  Hospitality: "bg-accent text-accent-foreground",
  Sports: "bg-primary/10 text-primary",
  Dining: "bg-gold/20 text-gold-foreground",
  VIP: "bg-gradient-gold text-gold-foreground",
  Workshop: "bg-secondary text-secondary-foreground",
};

const empty: Omit<Activity, "id"> = { title: "", description: "", date: "", time: "", location: "", category: "Hospitality", attendees: 0 };

const Activities = () => {
  const { toast } = useToast();
  const [items, setItems] = useState<Activity[]>(seed);
  const [search, setSearch] = useState("");
  const [filterCat, setFilterCat] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [form, setForm] = useState<Omit<Activity, "id">>(empty);
  const [viewing, setViewing] = useState<Activity | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Activity | null>(null);
  useEffect(() => {
    import("@/generated/api/activities")
      .then(({ listActivities }) => listActivities())
      .then((rows) => setItems(rows as Activity[]))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return items.filter((a) => {
      if (q && !`${a.title} ${a.location}`.toLowerCase().includes(q)) return false;
      if (filterCat !== "all" && a.category !== filterCat) return false;
      return true;
    });
  }, [items, search, filterCat]);

  const openCreate = () => { setEditing(null); setForm(empty); setFormOpen(true); };
  const openEdit = (a: Activity) => { setEditing(a); const { id, ...rest } = a; setForm(rest); setFormOpen(true); };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title) { toast({ title: "Title required", variant: "destructive" }); return; }
    (async () => {
      try {
        const api = await import("@/generated/api/activities");
        if (editing) {
          const updated = await api.updateActivities(editing.id, form as never);
          setItems((l) => l.map((a) => (a.id === editing.id ? { ...editing, ...form, ...updated } as Activity : a)));
          toast({ title: "Activity updated", description: form.title });
        } else {
          const created = await api.createActivities(form as never);
          setItems((l) => [{ ...form, ...created } as Activity, ...l]);
          toast({ title: "Activity created", description: form.title });
        }
        setFormOpen(false);
      } catch {
        toast({ title: "Save failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      }
    })();
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    (async () => {
      try {
        const { deleteActivities } = await import("@/generated/api/activities");
        await deleteActivities(target.id);
        setItems((l) => l.filter((a) => a.id !== target.id));
        toast({ title: "Activity deleted", description: target.title });
      } catch {
        toast({ title: "Delete failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setDeleteTarget(null);
      }
    })();
  };

  return (
    <AdminLayout>
      <div className="p-6 lg:p-8 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Activities</h1>
            <p className="text-muted-foreground mt-1">Build and manage activities for your event itinerary.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => { downloadCSV("activities_export.csv", items); toast({ title: "Exported", description: `${items.length} activities exported.` }); }}>Export</Button>
            <Button className="bg-gradient-primary shadow-sm hover:shadow-elevated transition-smooth" onClick={openCreate}><Plus className="h-4 w-4 mr-1" /> New Activity</Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input placeholder="Search activities..." className="pl-9 bg-card" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={filterCat} onValueChange={setFilterCat}>
            <SelectTrigger className="w-48 bg-card"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Categories</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {filtered.length === 0 ? (
          <Card className="shadow-card"><CardContent className="py-16 text-center text-muted-foreground">No activities match your filters.</CardContent></Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {filtered.map((a) => (
              <Card key={a.id} className="shadow-card hover:shadow-elevated transition-smooth border-border/60">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-3">
                    <CardTitle className="text-lg leading-tight">{a.title}</CardTitle>
                    <div className="flex items-center gap-1">
                      <Badge className={categoryColors[a.category]} variant="secondary">{a.category}</Badge>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-7 w-7 p-0"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setViewing(a)}><Eye className="mr-2 h-4 w-4" /> View</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(a)}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleteTarget(a)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5 text-sm text-muted-foreground">
                  <div className="flex items-center gap-2"><Calendar className="h-4 w-4" /> {a.date || "—"}</div>
                  <div className="flex items-center gap-2"><Clock className="h-4 w-4" /> {a.time || "—"}</div>
                  <div className="flex items-center gap-2"><MapPin className="h-4 w-4" /> {a.location || "—"}</div>
                  <div className="flex items-center justify-between pt-3 border-t border-border/60">
                    <span className="text-xs">{a.attendees} attendees</span>
                    <Button variant="ghost" size="sm" className="text-primary hover:text-primary hover:bg-primary/5" onClick={() => openEdit(a)}>Edit →</Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit Activity" : "New Activity"}</DialogTitle><DialogDescription>Activities appear in attendee itineraries.</DialogDescription></DialogHeader>
          <form onSubmit={submitForm} className="space-y-3">
            <div className="space-y-1.5"><Label>Title</Label><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Date</Label><Input value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} placeholder="Thu, Sep 5" /></div>
              <div className="space-y-1.5"><Label>Time</Label><Input value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} placeholder="19:00" /></div>
              <div className="space-y-1.5 col-span-2"><Label>Location</Label><Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Category</Label>
                <Select value={form.category} onValueChange={(v) => setForm({ ...form, category: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Attendees</Label><Input type="number" value={form.attendees} onChange={(e) => setForm({ ...form, attendees: +e.target.value || 0 })} /></div>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit">{editing ? "Save" : "Create"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{viewing?.title}</DialogTitle><DialogDescription>{viewing?.description}</DialogDescription></DialogHeader>
          {viewing && (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Date</span><span>{viewing.date}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Time</span><span>{viewing.time}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Location</span><span>{viewing.location}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Category</span><Badge>{viewing.category}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Attendees</span><span>{viewing.attendees}</span></div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete activity?</AlertDialogTitle><AlertDialogDescription>This will remove {deleteTarget?.title}.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default Activities;
