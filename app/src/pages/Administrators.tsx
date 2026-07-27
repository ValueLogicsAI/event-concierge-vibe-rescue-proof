import { useMemo, useState } from "react";
import { useEffect } from "react";
import { Search, MoreHorizontal, Mail, Shield, UserPlus, Trash2, Pencil, Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { useToast } from "@/hooks/use-toast";
import { downloadCSV } from "@/lib/csv";

type Admin = { id: number; name: string; email: string; role: string; status: "Active" | "Inactive"; lastLogin: string };

const seed: Admin[] = [];
// Gate 6B.2: mount-time live loading is not achievable within this boundary's
// approved span -- see EVENT_CONCIERGE_GATE6B2_LIVE_BINDING_PLAN_v1.0.md §2.1.
// Mutations below round-trip through the real, generated administrators
// adapter (src/generated/api/administrators.ts); lastLogin is never sent
// (response-only, per EVENT_CONCIERGE_API_CONTRACT_v1.0.json).

const roles = ["Super Admin", "Event Manager", "Content Manager"];
const empty: Omit<Admin, "id"> = { name: "", email: "", role: "Content Manager", status: "Active", lastLogin: "just now" };

const Administrators = () => {
  const { toast } = useToast();
  const [items, setItems] = useState<Admin[]>(seed);
  const [search, setSearch] = useState("");
  const [filterRole, setFilterRole] = useState("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Admin | null>(null);
  const [form, setForm] = useState<Omit<Admin, "id">>(empty);
  const [viewing, setViewing] = useState<Admin | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Admin | null>(null);
  useEffect(() => {
    import("@/generated/api/administrators")
      .then(({ listAdministrators }) => listAdministrators())
      .then((rows) => setItems(rows as Admin[]))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return items.filter((a) => {
      if (q && !`${a.name} ${a.email}`.toLowerCase().includes(q)) return false;
      if (filterRole !== "all" && a.role.toLowerCase().replace(/\s+/g, "_") !== filterRole) return false;
      return true;
    });
  }, [items, search, filterRole]);

  const allChecked = filtered.length > 0 && filtered.every((a) => selected.has(a.id));
  const toggleAll = () => { const n = new Set(selected); if (allChecked) filtered.forEach((a) => n.delete(a.id)); else filtered.forEach((a) => n.add(a.id)); setSelected(n); };
  const toggleOne = (id: number) => { const n = new Set(selected); n.has(id) ? n.delete(id) : n.add(id); setSelected(n); };

  const openCreate = () => { setEditing(null); setForm(empty); setFormOpen(true); };
  const openEdit = (a: Admin) => { setEditing(a); const { id, ...rest } = a; setForm(rest); setFormOpen(true); };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.email) { toast({ title: "Name and email required", variant: "destructive" }); return; }
    (async () => {
      try {
        const api = await import("@/generated/api/administrators");
        const payload = { name: form.name, email: form.email, role: form.role, status: form.status, lastLogin: undefined } as never;
        if (editing) {
          const updated = await api.updateAdministrators(editing.id, payload);
          setItems((l) => l.map((a) => (a.id === editing.id ? { ...editing, ...form, ...updated } as Admin : a)));
          toast({ title: "Administrator updated" });
        } else {
          const created = await api.createAdministrators(payload);
          setItems((l) => [{ ...form, ...created } as Admin, ...l]);
          toast({ title: "Administrator added", description: form.name });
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
        const { deleteAdministrators } = await import("@/generated/api/administrators");
        await deleteAdministrators(target.id);
        setItems((l) => l.filter((a) => a.id !== target.id));
        toast({ title: "Administrator removed" });
      } catch {
        toast({ title: "Remove failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setDeleteTarget(null);
      }
    })();
  };

  const bulkDelete = () => {
    const ids = Array.from(selected);
    (async () => {
      try {
        const { createBulkDeleteAdministrators } = await import("@/generated/api/administrators");
        await createBulkDeleteAdministrators({ ids } as never);
        setItems((l) => l.filter((a) => !selected.has(a.id)));
        toast({ title: "Administrators removed", description: `${selected.size} removed.` });
      } catch {
        toast({ title: "Bulk remove failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setSelected(new Set());
      }
    })();
  };

  const exportSel = () => {
    const rows = selected.size ? items.filter((a) => selected.has(a.id)) : items;
    downloadCSV("administrators_export.csv", rows);
    toast({ title: "Exported", description: `${rows.length} administrators exported.` });
  };

  const roleVariant = (r: string) => r === "Super Admin" ? "destructive" as const : r === "Event Manager" ? "default" as const : "secondary" as const;

  return (
    <AdminLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Administrators</h1>
            <p className="text-muted-foreground">Manage system administrators and permissions</p>
          </div>
          <Button onClick={openCreate}><UserPlus className="h-4 w-4 mr-2" /> Add Administrator</Button>
        </div>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Filters</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4">
              <div className="flex items-center space-x-2 flex-1 min-w-[300px]">
                <Search className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search by name or email..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Select value={filterRole} onValueChange={setFilterRole}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Roles</SelectItem>
                  <SelectItem value="super_admin">Super Admin</SelectItem>
                  <SelectItem value="event_manager">Event Manager</SelectItem>
                  <SelectItem value="content_manager">Content Manager</SelectItem>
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
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last Login</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground">No administrators match.</TableCell></TableRow>
                ) : filtered.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell><Checkbox checked={selected.has(a.id)} onCheckedChange={() => toggleOne(a.id)} /></TableCell>
                    <TableCell className="font-medium">{a.name}</TableCell>
                    <TableCell>{a.email}</TableCell>
                    <TableCell><Badge variant={roleVariant(a.role)}>{a.role}</Badge></TableCell>
                    <TableCell><Badge variant={a.status === "Active" ? "default" : "secondary"}>{a.status}</Badge></TableCell>
                    <TableCell className="text-muted-foreground">{a.lastLogin}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setViewing(a)}><Eye className="mr-2 h-4 w-4" /> View Details</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(a)}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => toast({ title: "Sending is not available", description: "Outbound messaging is not connected in this environment.", variant: "destructive" })}><Mail className="mr-2 h-4 w-4" /> Send Message</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleteTarget(a)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Remove Access</DropdownMenuItem>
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
          <p className="text-sm text-muted-foreground">Showing {filtered.length} of {items.length} administrators · {selected.size} selected</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportSel}>Export {selected.size ? "Selected" : "All"}</Button>
            <Button variant="outline" onClick={bulkDelete} disabled={!selected.size}>Remove Selected</Button>
          </div>
        </div>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit Administrator" : "Add Administrator"}</DialogTitle><DialogDescription>Manage team access and permissions.</DialogDescription></DialogHeader>
          <form onSubmit={submitForm} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Role</Label>
                <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{roles.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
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
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit">{editing ? "Save" : "Add"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><Shield className="h-4 w-4 text-primary" />{viewing?.name}</DialogTitle><DialogDescription>{viewing?.email}</DialogDescription></DialogHeader>
          {viewing && (
            <div className="space-y-2 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Role</span><Badge variant={roleVariant(viewing.role)}>{viewing.role}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Status</span><Badge>{viewing.status}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Last login</span><span>{viewing.lastLogin}</span></div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Remove access?</AlertDialogTitle><AlertDialogDescription>{deleteTarget?.name} will lose admin access immediately.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">Remove</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default Administrators;
