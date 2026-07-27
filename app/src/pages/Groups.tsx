import { useMemo, useState } from "react";
import { useEffect } from "react";
import { Search, MoreHorizontal, Users as UsersIcon, Plus, Eye, Pencil, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { useToast } from "@/hooks/use-toast";
import { downloadCSV } from "@/lib/csv";

type Group = { id: number; name: string; description: string; type: string; memberCount: number; status: "Active" | "Inactive"; color: string; createdDate: string };

const seed: Group[] = [];
// Gate 6B.2: mount-time live loading is not achievable within this boundary's
// approved span -- see EVENT_CONCIERGE_GATE6B2_LIVE_BINDING_PLAN_v1.0.md §2.1.
// Mutations below round-trip through the real, generated groups adapter
// (src/generated/api/groups.ts); memberCount is never sent (response-only,
// server-computed per EVENT_CONCIERGE_API_CONTRACT_v1.0.json) and is always
// replaced with the server's live-computed value after a successful save.

const types = ["VIP", "Media", "Standard", "Special", "Archive"];
const emptyGroup: Omit<Group, "id"> = { name: "", description: "", type: "Standard", memberCount: 0, status: "Active", color: "#16a34a", createdDate: new Date().toISOString().slice(0, 10) };

const Groups = () => {
  const { toast } = useToast();
  const [groups, setGroups] = useState<Group[]>(seed);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Group | null>(null);
  const [form, setForm] = useState<Omit<Group, "id">>(emptyGroup);
  const [viewing, setViewing] = useState<Group | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Group | null>(null);
  useEffect(() => {
    import("@/generated/api/groups")
      .then(({ listGroups }) => listGroups())
      .then((rows) => setGroups(rows as Group[]))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return groups.filter((g) => {
      if (q && !`${g.name} ${g.description}`.toLowerCase().includes(q)) return false;
      if (filterType !== "all" && g.type.toLowerCase() !== filterType) return false;
      return true;
    });
  }, [groups, searchTerm, filterType]);

  const allChecked = filtered.length > 0 && filtered.every((g) => selected.has(g.id));
  const toggleAll = () => { const n = new Set(selected); if (allChecked) filtered.forEach((g) => n.delete(g.id)); else filtered.forEach((g) => n.add(g.id)); setSelected(n); };
  const toggleOne = (id: number) => { const n = new Set(selected); n.has(id) ? n.delete(id) : n.add(id); setSelected(n); };

  const openCreate = () => { setEditing(null); setForm(emptyGroup); setFormOpen(true); };
  const openEdit = (g: Group) => { setEditing(g); const { id, ...rest } = g; setForm(rest); setFormOpen(true); };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name) { toast({ title: "Name required", variant: "destructive" }); return; }
    (async () => {
      try {
        const api = await import("@/generated/api/groups");
        const payload = { name: form.name, description: form.description, type: form.type, status: form.status, color: form.color, createdDate: form.createdDate, memberCount: undefined } as never;
        if (editing) {
          const updated = await api.updateGroups(editing.id, payload);
          setGroups((list) => list.map((g) => (g.id === editing.id ? { ...editing, ...form, ...updated } as Group : g)));
          toast({ title: "Group updated", description: form.name });
        } else {
          const created = await api.createGroups(payload);
          setGroups((list) => [{ ...form, ...created } as Group, ...list]);
          toast({ title: "Group created", description: form.name });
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
        const { deleteGroups } = await import("@/generated/api/groups");
        await deleteGroups(target.id);
        setGroups((list) => list.filter((g) => g.id !== target.id));
        toast({ title: "Group deleted", description: target.name });
      } catch {
        toast({ title: "Delete failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setDeleteTarget(null);
      }
    })();
  };

  const bulkDelete = () => {
    const ids = Array.from(selected);
    (async () => {
      try {
        const { createBulkDeleteGroups } = await import("@/generated/api/groups");
        await createBulkDeleteGroups({ ids } as never);
        setGroups((list) => list.filter((g) => !selected.has(g.id)));
        toast({ title: "Groups deleted", description: `${selected.size} groups removed.` });
      } catch {
        toast({ title: "Bulk delete failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setSelected(new Set());
      }
    })();
  };

  const exportGroups = () => {
    const rows = selected.size ? groups.filter((g) => selected.has(g.id)) : groups;
    downloadCSV("groups_export.csv", rows);
    toast({ title: "Exported", description: `${rows.length} groups exported.` });
  };

  const typeVariant = (t: string) => t === "VIP" ? "destructive" as const : t === "Media" ? "default" as const : t === "Archive" ? "outline" as const : "secondary" as const;

  return (
    <AdminLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Groups Management</h1>
            <p className="text-muted-foreground">Organize attendees into custom groups</p>
          </div>
          <Button onClick={openCreate}><Plus className="h-4 w-4 mr-2" /> Create Group</Button>
        </div>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Filters</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4">
              <div className="flex items-center space-x-2 flex-1 min-w-[300px]">
                <Search className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search by name or description..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
              <Select value={filterType} onValueChange={setFilterType}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {types.map((t) => <SelectItem key={t} value={t.toLowerCase()}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12"><Checkbox checked={allChecked} onCheckedChange={toggleAll} /></TableHead>
                  <TableHead>Group Name</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Members</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={8} className="text-center py-10 text-muted-foreground">No groups match your filters.</TableCell></TableRow>
                ) : filtered.map((g) => (
                  <TableRow key={g.id}>
                    <TableCell><Checkbox checked={selected.has(g.id)} onCheckedChange={() => toggleOne(g.id)} /></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <div className="h-3 w-3 rounded-full" style={{ backgroundColor: g.color }} />
                        <span className="font-medium">{g.name}</span>
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground max-w-xs truncate">{g.description}</TableCell>
                    <TableCell><Badge variant={typeVariant(g.type)}>{g.type}</Badge></TableCell>
                    <TableCell><div className="flex items-center gap-1"><UsersIcon className="h-4 w-4 text-muted-foreground" />{g.memberCount}</div></TableCell>
                    <TableCell><Badge variant={g.status === "Active" ? "default" : "secondary"}>{g.status}</Badge></TableCell>
                    <TableCell className="text-muted-foreground">{new Date(g.createdDate).toLocaleDateString()}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setViewing(g)}><Eye className="mr-2 h-4 w-4" /> View Details</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(g)}><Pencil className="mr-2 h-4 w-4" /> Edit Group</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => toast({ title: "Manage Members", description: `${g.memberCount} members in ${g.name}` })}><UserPlus className="mr-2 h-4 w-4" /> Manage Members</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleteTarget(g)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        <div className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">Showing {filtered.length} of {groups.length} groups · {selected.size} selected</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportGroups}>Export {selected.size ? "Selected" : "All"}</Button>
            <Button variant="outline" onClick={bulkDelete} disabled={!selected.size}>Delete Selected</Button>
          </div>
        </div>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit Group" : "Create Group"}</DialogTitle><DialogDescription>{editing ? "Update group details." : "Create a new attendee group."}</DialogDescription></DialogHeader>
          <form onSubmit={submitForm} className="space-y-3">
            <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Description</Label><Textarea rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{types.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as "Active" | "Inactive" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Color</Label><Input type="color" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} className="h-10 p-1" /></div>
              <div className="space-y-1.5"><Label>Members</Label><Input type="number" value={form.memberCount} onChange={(e) => setForm({ ...form, memberCount: +e.target.value || 0 })} /></div>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit">{editing ? "Save" : "Create"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ backgroundColor: viewing?.color }} />{viewing?.name}</DialogTitle><DialogDescription>{viewing?.description}</DialogDescription></DialogHeader>
          {viewing && (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Type</span><Badge variant={typeVariant(viewing.type)}>{viewing.type}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Members</span><span>{viewing.memberCount}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Status</span><Badge>{viewing.status}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Created</span><span>{new Date(viewing.createdDate).toLocaleDateString()}</span></div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete group?</AlertDialogTitle><AlertDialogDescription>This will remove {deleteTarget?.name} permanently.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default Groups;
