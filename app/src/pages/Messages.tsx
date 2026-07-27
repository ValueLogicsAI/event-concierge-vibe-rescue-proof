import { useMemo, useState } from "react";
import { useEffect } from "react";
import { Search, MoreHorizontal, Send, MessageSquare, Eye, Trash2, Clock, Pencil, Forward } from "lucide-react";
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

type Message = {
  id: number;
  subject: string;
  body: string;
  recipient: string;
  recipientCount: number;
  type: "Email" | "SMS" | "Push";
  status: "Sent" | "Scheduled" | "Draft" | "Failed";
  sentDate: string | null;
  deliveryRate: string;
  openRate: string;
};

const seed: Message[] = [];
// Gate 6B.2: mount-time live loading is not achievable within this boundary's
// approved span -- see EVENT_CONCIERGE_GATE6B2_LIVE_BINDING_PLAN_v1.0.md §2.1.
// Mutations below round-trip through the real, generated messages adapter
// (src/generated/api/messages.ts). sentDate/deliveryRate/openRate are never
// sent (response-only, server-derived) -- see §2.3 for sendNow's own,
// separately-scoped truthful-blocked treatment (this is the blocked
// messages.send operation, not a real dispatch).

const recipients = ["All Attendees", "All VIP Attendees", "Media Personnel", "Speaker Group", "Standard Attendees"];
const empty: Omit<Message, "id"> = { subject: "", body: "", recipient: "All Attendees", recipientCount: 245, type: "Email", status: "Draft", sentDate: null, deliveryRate: "Draft", openRate: "Draft" };

const Messages = () => {
  const { toast } = useToast();
  const [items, setItems] = useState<Message[]>(seed);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterType, setFilterType] = useState("all");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Message | null>(null);
  const [form, setForm] = useState<Omit<Message, "id">>(empty);
  const [viewing, setViewing] = useState<Message | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Message | null>(null);
  useEffect(() => {
    import("@/generated/api/messages")
      .then(({ listMessages }) => listMessages())
      .then((rows) => setItems(rows as Message[]))
      .catch(() => undefined);
  }, []);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return items.filter((m) => {
      if (q && !`${m.subject} ${m.recipient}`.toLowerCase().includes(q)) return false;
      if (filterStatus !== "all" && m.status.toLowerCase() !== filterStatus) return false;
      if (filterType !== "all" && m.type.toLowerCase() !== filterType) return false;
      return true;
    });
  }, [items, search, filterStatus, filterType]);

  const allChecked = filtered.length > 0 && filtered.every((m) => selected.has(m.id));
  const toggleAll = () => { const n = new Set(selected); if (allChecked) filtered.forEach((m) => n.delete(m.id)); else filtered.forEach((m) => n.add(m.id)); setSelected(n); };
  const toggleOne = (id: number) => { const n = new Set(selected); n.has(id) ? n.delete(id) : n.add(id); setSelected(n); };

  const openCompose = () => { setEditing(null); setForm(empty); setFormOpen(true); };
  const openEdit = (m: Message) => { setEditing(m); const { id, ...rest } = m; setForm(rest); setFormOpen(true); };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.subject) { toast({ title: "Subject required", variant: "destructive" }); return; }
    (async () => {
      try {
        const api = await import("@/generated/api/messages");
        const payload = { subject: form.subject, body: form.body, recipient: form.recipient, recipientCount: form.recipientCount, type: form.type, status: form.status, sentDate: undefined, deliveryRate: undefined, openRate: undefined } as never;
        if (editing) {
          const updated = await api.updateMessages(editing.id, payload);
          setItems((l) => l.map((m) => (m.id === editing.id ? { ...editing, ...form, ...updated } as Message : m)));
          toast({ title: "Message updated" });
        } else {
          const created = await api.createMessages(payload);
          setItems((l) => [{ ...form, ...created } as Message, ...l]);
          toast({ title: "Message saved", description: `Saved as ${form.status.toLowerCase()}.` });
        }
        setFormOpen(false);
      } catch {
        toast({ title: "Save failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      }
    })();
  };

  const sendNow = (m: Message) => {
    toast({ title: "Sending is not available", description: "Outbound delivery is not connected in this environment; message status was not changed.", variant: "destructive" });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    (async () => {
      try {
        const { deleteMessages } = await import("@/generated/api/messages");
        await deleteMessages(target.id);
        setItems((l) => l.filter((m) => m.id !== target.id));
        toast({ title: "Message deleted" });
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
        const { createBulkDeleteMessages } = await import("@/generated/api/messages");
        await createBulkDeleteMessages({ ids } as never);
        setItems((l) => l.filter((m) => !selected.has(m.id)));
        toast({ title: "Messages deleted", description: `${selected.size} removed.` });
      } catch {
        toast({ title: "Bulk delete failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
      } finally {
        setSelected(new Set());
      }
    })();
  };

  const exportSel = () => {
    const rows = selected.size ? items.filter((m) => selected.has(m.id)) : items;
    downloadCSV("messages_export.csv", rows);
    toast({ title: "Exported", description: `${rows.length} messages exported.` });
  };

  const statusVariant = (s: string) => s === "Sent" ? "default" as const : s === "Failed" ? "destructive" as const : s === "Scheduled" ? "secondary" as const : "outline" as const;
  const typeVariant = (t: string) => t === "Email" ? "default" as const : t === "SMS" ? "secondary" as const : "outline" as const;

  return (
    <AdminLayout>
      <div className="p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-display font-semibold tracking-tight">Messages</h1>
            <p className="text-muted-foreground">Manage event communications and notifications</p>
          </div>
          <Button onClick={openCompose}><Send className="h-4 w-4 mr-2" /> Compose Message</Button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[
            { icon: MessageSquare, label: "Total", value: items.length },
            { icon: Send, label: "Sent", value: items.filter((m) => m.status === "Sent").length },
            { icon: Clock, label: "Scheduled", value: items.filter((m) => m.status === "Scheduled").length },
            { icon: Pencil, label: "Drafts", value: items.filter((m) => m.status === "Draft").length },
          ].map((s, i) => (
            <Card key={i}><CardContent className="p-4 flex items-center gap-3"><s.icon className="h-8 w-8 text-primary" /><div><p className="text-2xl font-bold">{s.value}</p><p className="text-xs text-muted-foreground">{s.label}</p></div></CardContent></Card>
          ))}
        </div>

        <Card className="shadow-card">
          <CardHeader><CardTitle>Filters</CardTitle></CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-4">
              <div className="flex items-center space-x-2 flex-1 min-w-[300px]">
                <Search className="h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search by subject or recipient..." value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="sent">Sent</SelectItem>
                  <SelectItem value="scheduled">Scheduled</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="failed">Failed</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterType} onValueChange={setFilterType}>
                <SelectTrigger className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                  <SelectItem value="sms">SMS</SelectItem>
                  <SelectItem value="push">Push</SelectItem>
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
                  <TableHead>Subject</TableHead>
                  <TableHead>Recipient</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Sent</TableHead>
                  <TableHead>Delivery</TableHead>
                  <TableHead>Opens</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow><TableCell colSpan={9} className="text-center py-10 text-muted-foreground">No messages match your filters.</TableCell></TableRow>
                ) : filtered.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell><Checkbox checked={selected.has(m.id)} onCheckedChange={() => toggleOne(m.id)} /></TableCell>
                    <TableCell className="font-medium max-w-xs truncate">{m.subject}</TableCell>
                    <TableCell><div className="font-medium text-sm">{m.recipient}</div><div className="text-xs text-muted-foreground">{m.recipientCount} recipients</div></TableCell>
                    <TableCell><Badge variant={typeVariant(m.type)}>{m.type}</Badge></TableCell>
                    <TableCell><Badge variant={statusVariant(m.status)}>{m.status}</Badge></TableCell>
                    <TableCell className="text-muted-foreground text-sm">{m.sentDate ? new Date(m.sentDate).toLocaleString() : "—"}</TableCell>
                    <TableCell>{m.deliveryRate}</TableCell>
                    <TableCell>{m.openRate}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><Button variant="ghost" size="sm"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setViewing(m)}><Eye className="mr-2 h-4 w-4" /> View Details</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => openEdit(m)}><Pencil className="mr-2 h-4 w-4" /> Edit</DropdownMenuItem>
                          {(m.status === "Draft" || m.status === "Failed") && <DropdownMenuItem onClick={() => sendNow(m)}><Send className="mr-2 h-4 w-4" /> Send now</DropdownMenuItem>}
                          <DropdownMenuItem onClick={() => toast({ title: "Forwarded", description: m.subject })}><Forward className="mr-2 h-4 w-4" /> Forward</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => setDeleteTarget(m)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" /> Delete</DropdownMenuItem>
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
          <p className="text-sm text-muted-foreground">Showing {filtered.length} of {items.length} messages · {selected.size} selected</p>
          <div className="flex gap-2">
            <Button variant="outline" onClick={exportSel}>Export {selected.size ? "Selected" : "All"}</Button>
            <Button variant="outline" onClick={bulkDelete} disabled={!selected.size}>Delete Selected</Button>
          </div>
        </div>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? "Edit Message" : "Compose Message"}</DialogTitle><DialogDescription>Send to attendees, drafts, or schedule.</DialogDescription></DialogHeader>
          <form onSubmit={submitForm} className="space-y-3">
            <div className="space-y-1.5"><Label>Subject</Label><Input value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></div>
            <div className="space-y-1.5"><Label>Body</Label><Textarea rows={4} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5"><Label>Recipient</Label>
                <Select value={form.recipient} onValueChange={(v) => setForm({ ...form, recipient: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{recipients.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Type</Label>
                <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v as Message["type"] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Email">Email</SelectItem>
                    <SelectItem value="SMS">SMS</SelectItem>
                    <SelectItem value="Push">Push</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5"><Label>Status</Label>
                <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as Message["status"] })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Draft">Draft</SelectItem>
                    <SelectItem value="Scheduled">Scheduled</SelectItem>
                    <SelectItem value="Sent">Sent</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setFormOpen(false)}>Cancel</Button><Button type="submit">Save</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{viewing?.subject}</DialogTitle><DialogDescription>To: {viewing?.recipient} · {viewing?.recipientCount} recipients</DialogDescription></DialogHeader>
          {viewing && (
            <div className="space-y-3 text-sm">
              <p className="whitespace-pre-wrap leading-relaxed">{viewing.body}</p>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t text-xs">
                <div><span className="text-muted-foreground">Type:</span> {viewing.type}</div>
                <div><span className="text-muted-foreground">Status:</span> {viewing.status}</div>
                <div><span className="text-muted-foreground">Delivery:</span> {viewing.deliveryRate}</div>
                <div><span className="text-muted-foreground">Opens:</span> {viewing.openRate}</div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Delete message?</AlertDialogTitle><AlertDialogDescription>This will permanently remove "{deleteTarget?.subject}".</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={confirmDelete} className="bg-destructive hover:bg-destructive/90">Delete</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </AdminLayout>
  );
};

export default Messages;
