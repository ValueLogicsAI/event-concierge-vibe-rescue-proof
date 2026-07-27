import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Search, MoreHorizontal, Mail, MessageCircle, Phone, Eye, UserPlus, Pencil, Trash2,
} from "lucide-react";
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

type User = {
  id: number;
  name: string;
  email: string;
  phone: string;
  guestType: string;
  group: string;
  requirements: string[];
  comms: string[];
};

const seed: User[] = [];
// Gate 6B.2: mount-time live loading is not achievable within this boundary's
// approved span (useState<User[]>(seed) below is outside it, and no
// useEffect-shaped boundary exists for the source adapter to target) --
// see EVENT_CONCIERGE_GATE6B2_LIVE_BINDING_PLAN_v1.0.md §2.1. All mutations
// below now round-trip through the real, generated attendees adapter
// (src/generated/api/attendees.ts) and reconcile local state from its response.

const allGroups = ["Unassigned", "VIP Attendees", "Media Group", "Standard Attendees", "Speakers & Presenters"];
const allTypes = ["VIP", "Media", "Standard", "Speaker"];

const reqIcon: Record<string, string> = { dietary: "🍽", medical: "⚕", accessibility: "♿", accommodation: "🏨" };

const emptyUser: Omit<User, "id"> = { name: "", email: "", phone: "", guestType: "Standard", group: "Unassigned", requirements: [], comms: ["email"] };

const Users = () => {
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const [users, setUsers] = useState<User[]>(seed);
  const [searchTerm, setSearchTerm] = useState("");
  const [filterGroup, setFilterGroup] = useState("all");
  const [filterStatus, setFilterStatus] = useState(searchParams.get("filter") === "unassigned" ? "unassigned" : "all");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  useEffect(() => {
    const f = searchParams.get("filter");
    if (f === "unassigned") setFilterStatus("unassigned");
  }, [searchParams]);
  useEffect(() => {
    import("@/generated/api/attendees")
      .then(({ listAttendees }) => listAttendees())
      .then((rows) => setUsers(rows as User[]))
      .catch(() => undefined);
  }, []);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState<Omit<User, "id">>(emptyUser);

  const [viewing, setViewing] = useState<User | null>(null);
  const [assignTarget, setAssignTarget] = useState<User | null>(null);
  const [assignGroup, setAssignGroup] = useState("Unassigned");
  const [contactTarget, setContactTarget] = useState<User | null>(null);
  const [contactMsg, setContactMsg] = useState("");
  const [contactChannel, setContactChannel] = useState("email");
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkGroup, setBulkGroup] = useState("Unassigned");

  const filtered = useMemo(() => {
    const q = searchTerm.toLowerCase().trim();
    return users.filter((u) => {
      if (q && !`${u.name} ${u.email}`.toLowerCase().includes(q)) return false;
      if (filterStatus === "assigned" && u.group === "Unassigned") return false;
      if (filterStatus === "unassigned" && u.group !== "Unassigned") return false;
      if (filterGroup !== "all") {
        const map: Record<string, string> = { vip: "VIP", media: "Media", standard: "Standard", unassigned: "Unassigned" };
        const needle = map[filterGroup];
        if (filterGroup === "unassigned") return u.group === "Unassigned";
        if (needle && !u.group.includes(needle)) return false;
      }
      return true;
    });
  }, [users, searchTerm, filterStatus, filterGroup]);

  const allChecked = filtered.length > 0 && filtered.every((u) => selected.has(u.id));
  const toggleAll = () => {
    const next = new Set(selected);
    if (allChecked) filtered.forEach((u) => next.delete(u.id));
    else filtered.forEach((u) => next.add(u.id));
    setSelected(next);
  };
  const toggleOne = (id: number) => {
    const next = new Set(selected);
    next.has(id) ? next.delete(id) : next.add(id);
    setSelected(next);
  };

  const openCreate = () => { setEditing(null); setForm(emptyUser); setFormOpen(true); };
  const openEdit = (u: User) => { setEditing(u); const { id, ...rest } = u; setForm(rest); setFormOpen(true); };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name || !form.email) {
      toast({ title: "Missing fields", description: "Name and email are required.", variant: "destructive" });
      return;
    }
    (async () => {
      try {
        const api = await import("@/generated/api/attendees");
        if (editing) {
          const updated = await api.updateAttendees(editing.id, form as never);
          setUsers((list) => list.map((u) => (u.id === editing.id ? { ...editing, ...form, ...updated } as User : u)));
          toast({ title: "User updated", description: `${form.name} has been updated.` });
        } else {
          const created = await api.createAttendees(form as never);
          setUsers((list) => [{ ...form, ...created } as User, ...list]);
          toast({ title: "User added", description: `${form.name} has been added.` });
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
        const { deleteAttendees } = await import("@/generated/api/attendees");
        await deleteAttendees(target.id);
        setUsers((list) => list.filter((u) => u.id !== target.id));
        toast({ title: "User deleted", description: `${target.name} was removed.` });
      } catch {
        toast({ title: "Delete failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setDeleteTarget(null);
      }
    })();
  };

  const submitAssign = () => {
    if (!assignTarget) return;
    const target = assignTarget;
    (async () => {
      try {
        const { createAssignGroupAttendees } = await import("@/generated/api/attendees");
        const result = await createAssignGroupAttendees(target.id, { group: assignGroup } as never);
        setUsers((list) => list.map((u) => (u.id === target.id ? { ...u, group: (result as { group: string }).group ?? assignGroup } : u)));
        toast({ title: "Group assigned", description: `${target.name} → ${assignGroup}` });
      } catch {
        toast({ title: "Assign failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setAssignTarget(null);
      }
    })();
  };

  const submitContact = () => {
    if (!contactTarget || !contactMsg.trim()) return;
    toast({ title: "Message sent", description: `${contactChannel.toUpperCase()} → ${contactTarget.name}` });
    setContactTarget(null);
    setContactMsg("");
  };

  const exportSelected = () => {
    const rows = users.filter((u) => selected.has(u.id));
    if (!rows.length) {
      toast({ title: "Nothing selected", description: "Select users first.", variant: "destructive" });
      return;
    }
    downloadCSV("users_export.csv", rows);
    toast({ title: "Exported", description: `${rows.length} users exported.` });
  };

  const submitBulkAssign = () => {
    const ids = Array.from(selected);
    (async () => {
      try {
        const { createBulkAssignGroupAttendees } = await import("@/generated/api/attendees");
        await createBulkAssignGroupAttendees({ ids, group: bulkGroup } as never);
        setUsers((list) => list.map((u) => (selected.has(u.id) ? { ...u, group: bulkGroup } : u)));
        toast({ title: "Bulk assigned", description: `${selected.size} users → ${bulkGroup}` });
      } catch {
        toast({ title: "Bulk assign failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setBulkAssignOpen(false);
        setSelected(new Set());
      }
    })();
  };

  const getGroupBadgeVariant = (group: string) => {
    if (group === "Unassigned") return "secondary" as const;
    if (group.includes("VIP")) return "destructive" as const;
    if (group.includes("Media")) return "outline" as const;
    return "default" as const;
  };

  return (
    <AdminLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Users Management</h1>
            <p className="text-muted-foreground">Manage event attendees and assignments</p>
          </div>
          <Button onClick={openCreate}><UserPlus className="h-4 w-4 mr-2" /> Add User</Button>
        </div>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Filters</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-3">
              <div className="relative flex-1 min-w-[260px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input placeholder="Search by name or email..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-9 bg-card" />
              </div>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Users</SelectItem>
                  <SelectItem value="assigned">Assigned</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterGroup} onValueChange={setFilterGroup}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Groups</SelectItem>
                  <SelectItem value="vip">VIP</SelectItem>
                  <SelectItem value="media">Media</SelectItem>
                  <SelectItem value="standard">Standard</SelectItem>
                  <SelectItem value="unassigned">Unassigned</SelectItem>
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
                  <TableHead>Phone</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Group</TableHead>
                  <TableHead>Requirements</TableHead>
                  <TableHead>Comms</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="text-center py-10 text-muted-foreground">No users match your filters.</TableCell></TableRow>
                ) : filtered.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell><Checkbox checked={selected.has(user.id)} onCheckedChange={() => toggleOne(user.id)} /></TableCell>
                    <TableCell className="font-medium">{user.name}</TableCell>
                    <TableCell>{user.email}</TableCell>
                    <TableCell>{user.phone}</TableCell>
                    <TableCell><Badge variant="outline">{user.guestType}</Badge></TableCell>
                    <TableCell><Badge variant={getGroupBadgeVariant(user.group)}>{user.group}</Badge></TableCell>
                    <TableCell>
                      <div className="flex space-x-1">
                        {user.requirements.map((r, i) => <span key={i} className="text-lg">{reqIcon[r]}</span>)}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex space-x-1">
                        {user.comms.includes("email") && <Mail className="h-4 w-4 text-primary" />}
                        {user.comms.includes("whatsapp") && <MessageCircle className="h-4 w-4 text-success" />}
                      </div>
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setViewing(user)}><Eye className="mr-2 h-4 w-4" /> View Details</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setAssignTarget(user); setAssignGroup(user.group); }}><UserPlus className="mr-2 h-4 w-4" /> Assign to Group</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setContactTarget(user); setContactMsg(""); setContactChannel("email"); }}><Phone className="mr-2 h-4 w-4" /> Contact User</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(user)}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleteTarget(user)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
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
          <p className="text-sm text-muted-foreground">Showing {filtered.length} of {users.length} users · {selected.size} selected</p>
          <div className="flex space-x-2">
            <Button variant="outline" onClick={exportSelected} disabled={!selected.size}>Export Selected</Button>
            <Button variant="outline" onClick={() => setBulkAssignOpen(true)} disabled={!selected.size}>Bulk Assign</Button>
          </div>
        </div>
      </div>

      {/* Add/Edit Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit User" : "Add User"}</DialogTitle>
            <DialogDescription>{editing ? "Update attendee details." : "Create a new attendee."}</DialogDescription>
          </DialogHeader>
          <form onSubmit={submitForm} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Name</Label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
              <div className="space-y-1.5"><Label>Phone</Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              <div className="space-y-1.5">
                <Label>Guest Type</Label>
                <Select value={form.guestType} onValueChange={(v) => setForm({ ...form, guestType: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{allTypes.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5 col-span-2">
                <Label>Group</Label>
                <Select value={form.group} onValueChange={(v) => setForm({ ...form, group: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{allGroups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button>
              <Button type="submit">{editing ? "Save" : "Create"}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* View Details */}
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{viewing?.name}</DialogTitle><DialogDescription>{viewing?.email}</DialogDescription></DialogHeader>
          {viewing && (
            <div className="space-y-3 text-sm">
              <div className="flex justify-between"><span className="text-muted-foreground">Phone</span><span>{viewing.phone}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Guest Type</span><Badge variant="outline">{viewing.guestType}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Group</span><Badge>{viewing.group}</Badge></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Requirements</span><span>{viewing.requirements.length ? viewing.requirements.join(", ") : "—"}</span></div>
              <div className="flex justify-between"><span className="text-muted-foreground">Communications</span><span>{viewing.comms.join(", ")}</span></div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Assign Group */}
      <Dialog open={!!assignTarget} onOpenChange={(o) => !o && setAssignTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Assign to Group</DialogTitle><DialogDescription>Move {assignTarget?.name} to a different group.</DialogDescription></DialogHeader>
          <div className="space-y-1.5">
            <Label>Group</Label>
            <Select value={assignGroup} onValueChange={setAssignGroup}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{allGroups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignTarget(null)}>Cancel</Button>
            <Button onClick={submitAssign}>Assign</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Contact */}
      <Dialog open={!!contactTarget} onOpenChange={(o) => !o && setContactTarget(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Contact {contactTarget?.name}</DialogTitle><DialogDescription>Send a quick message.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Channel</Label>
              <Select value={contactChannel} onValueChange={setContactChannel}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="email">Email</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="sms">SMS</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5"><Label>Message</Label><Textarea rows={4} value={contactMsg} onChange={(e) => setContactMsg(e.target.value)} placeholder="Write your message..." /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setContactTarget(null)}>Cancel</Button>
            <Button onClick={submitContact}>Send</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Assign */}
      <Dialog open={bulkAssignOpen} onOpenChange={setBulkAssignOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Bulk Assign Group</DialogTitle><DialogDescription>Assign {selected.size} users to a group.</DialogDescription></DialogHeader>
          <Select value={bulkGroup} onValueChange={setBulkGroup}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>{allGroups.map((g) => <SelectItem key={g} value={g}>{g}</SelectItem>)}</SelectContent>
          </Select>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkAssignOpen(false)}>Cancel</Button>
            <Button onClick={submitBulkAssign}>Apply</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete user?</AlertDialogTitle>
            <AlertDialogDescription>This will permanently remove {deleteTarget?.name} from the event.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default Users;
