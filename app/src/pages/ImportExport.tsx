import { useRef, useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Upload, Download, FileSpreadsheet, FileJson, CheckCircle2, Clock } from "lucide-react";
import { toast } from "@/hooks/use-toast";

type Job = { id: string; name: string; type: "import" | "export"; status: "completed" | "processing"; rows: number; date: string };

const initialJobs: Job[] = [
  { id: "j1", name: "attendees_oct_2025.csv", type: "import", status: "completed", rows: 245, date: "2 hours ago" },
  { id: "j2", name: "vip_guests_export.xlsx", type: "export", status: "completed", rows: 89, date: "yesterday" },
  { id: "j3", name: "media_contacts.csv", type: "import", status: "processing", rows: 32, date: "just now" },
];

const ImportExport = () => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<Job[]>(initialJobs);

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const job: Job = {
      id: `j${Date.now()}`,
      name: file.name,
      type: "import",
      status: "processing",
      rows: Math.floor(Math.random() * 200) + 10,
      date: "just now",
    };
    setJobs((j) => [job, ...j]);
    toast({ title: "Import started", description: `${file.name} is being processed.` });
    setTimeout(() => {
      setJobs((list) => list.map((it) => (it.id === job.id ? { ...it, status: "completed" } : it)));
      toast({ title: "Import complete", description: `${file.name} processed successfully.` });
    }, 1500);
    e.target.value = "";
  };

  const handleExport = (kind: string) => {
    const job: Job = {
      id: `j${Date.now()}`,
      name: `${kind}_export_${new Date().toISOString().slice(0, 10)}.csv`,
      type: "export",
      status: "completed",
      rows: 245,
      date: "just now",
    };
    setJobs((j) => [job, ...j]);
    toast({ title: "Export ready", description: `${job.name} has been generated.` });
  };

  return (
    <AdminLayout>
      <div className="p-6 lg:p-8 space-y-6">
        <div>
          <h1 className="text-3xl font-display font-semibold tracking-tight">Import / Export</h1>
          <p className="text-muted-foreground mt-1">Bulk import attendees or export your event data.</p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Upload className="h-5 w-5 text-primary" /> Import Data</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">Upload a CSV or Excel file. Supported: attendees, groups, activities.</p>
              <input ref={fileRef} type="file" accept=".csv,.xlsx,.json" hidden onChange={handleFile} />
              <div
                onClick={() => fileRef.current?.click()}
                className="border-2 border-dashed border-border rounded-lg p-8 text-center hover:bg-accent/30 cursor-pointer transition-smooth"
              >
                <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                <p className="text-sm font-medium">Click to browse or drop a file</p>
                <p className="text-xs text-muted-foreground mt-1">CSV, XLSX, JSON · up to 10MB</p>
              </div>
              <Button variant="outline" className="w-full" onClick={() => toast({ title: "Template downloaded", description: "attendees_template.csv" })}>
                <Download className="h-4 w-4 mr-2" /> Download template
              </Button>
            </CardContent>
          </Card>

          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Download className="h-5 w-5 text-primary" /> Export Data</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">Choose a dataset to export.</p>
              {["attendees", "groups", "activities", "messages"].map((k) => (
                <Button key={k} variant="outline" className="w-full justify-between" onClick={() => handleExport(k)}>
                  <span className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4" /> {k.charAt(0).toUpperCase() + k.slice(1)}</span>
                  <Download className="h-4 w-4" />
                </Button>
              ))}
              <Button variant="outline" className="w-full justify-between" onClick={() => handleExport("full_backup")}>
                <span className="flex items-center gap-2"><FileJson className="h-4 w-4" /> Full Backup (JSON)</span>
                <Download className="h-4 w-4" />
              </Button>
            </CardContent>
          </Card>
        </div>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle>Recent Jobs</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y">
              {jobs.map((job) => (
                <div key={job.id} className="flex items-center justify-between px-6 py-4">
                  <div className="flex items-center gap-3">
                    {job.status === "completed" ? (
                      <CheckCircle2 className="h-5 w-5 text-success" />
                    ) : (
                      <Clock className="h-5 w-5 text-warning animate-pulse" />
                    )}
                    <div>
                      <p className="font-medium text-sm">{job.name}</p>
                      <p className="text-xs text-muted-foreground">{job.rows} rows · {job.date}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={job.type === "import" ? "secondary" : "outline"}>{job.type}</Badge>
                    <Badge variant={job.status === "completed" ? "default" : "secondary"}>{job.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </AdminLayout>
  );
};

export default ImportExport;
