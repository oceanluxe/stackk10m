import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EntityTasksWidget } from "@/components/tasks/EntityTasksWidget";
import { useToast } from "@/hooks/use-toast";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveProgramConfig } from "@/lib/programConfig";
import { programLabel } from "@shared/programs";
import { 
  Users, 
  Plus, 
  Search, 
  Phone, 
  Mail, 
  Building2, 
  DollarSign, 
  Star, 
  MessageSquare,
  Trash2,
  Edit,
  CheckCircle,
  XCircle,
  TrendingUp,
  Calendar,
  Send
} from "lucide-react";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { apiRequest } from "@/lib/queryClient";
import { CrmImportExportDialog } from "@/components/crm/CrmImportExportDialog";
import { QuickLogCallDialog } from "@/components/buyers/QuickLogCallDialog";
import { BuyerCallHistory } from "@/components/buyers/BuyerCallHistory";
import { BuyerScriptsPanel } from "@/components/buyers/BuyerScriptsPanel";
import { BuyerQualificationPanel } from "@/components/buyers/BuyerQualificationPanel";
import { BUYER_PIPELINE, formatBuyerStatus, buyerStatusColor, formatDisposition } from "@/lib/dispositions";
import { useLocation } from "wouter";

interface Buyer {
  id: number;
  name: string;
  company: string | null;
  email: string | null;
  phone: string | null;
  preferredPropertyTypes: string[] | null;
  preferredAreas: string[] | null;
  minBudget: string | null;
  maxBudget: string | null;
  dealsPerMonth: number | null;
  proofOfFunds: boolean | null;
  proofOfFundsVerifiedAt: string | null;
  proofOfFundsNotes: string | null;
  isVip: boolean | null;
  status: string | null;
  totalDeals: number | null;
  totalRevenue: string | null;
  notes: string | null;
  tags: string[] | null;
  lastContactDate: string | null;
  doNotCall: boolean | null;
  dncUpdatedAt: string | null;
  buyerStatus: string | null;
  ownerUserId: number | null;
  nextAction: string | null;
  nextActionAt: string | null;
  lastCallDisposition: string | null;
  interestLevel: string | null;
  createdAt: string;
}

interface BuyerCommunication {
  id: number;
  buyerId: number;
  userId: number;
  type: string;
  subject: string | null;
  content: string | null;
  direction: string | null;
  createdAt: string;
}

const propertyTypeOptions = [
  "Single Family",
  "Multi-Family",
  "Land",
  "Commercial",
  "Industrial",
  "Mixed Use",
  "Mobile Homes",
  "Condos/Townhomes"
];

type BuyerFormData = {
  name: string;
  company: string;
  email: string;
  phone: string;
  preferredPropertyTypes: string[];
  preferredAreas: string;
  zipCodes: string;
  minBudget: string;
  maxBudget: string;
  minBeds: string;
  maxBeds: string;
  dealsPerMonth: string;
  proofOfFunds: boolean;
  proofOfFundsNotes: string;
  isVip: boolean;
  notes: string;
  tags: string;
};

function BuyerForm({
  formData,
  setFormData,
  isEdit = false,
  onSubmit,
  isPending,
}: {
  formData: BuyerFormData;
  setFormData: Dispatch<SetStateAction<BuyerFormData>>;
  isEdit?: boolean;
  onSubmit: () => void;
  isPending: boolean;
}) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label>Name *</Label>
          <Input
            value={formData.name}
            onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
            placeholder="John Smith"
            data-testid="input-buyer-name"
          />
        </div>
        <div>
          <Label>Company</Label>
          <Input
            value={formData.company}
            onChange={(e) => setFormData((p) => ({ ...p, company: e.target.value }))}
            placeholder="ABC Investments LLC"
            data-testid="input-buyer-company"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label>Email</Label>
          <Input
            type="email"
            value={formData.email}
            onChange={(e) => setFormData((p) => ({ ...p, email: e.target.value }))}
            placeholder="john@example.com"
            data-testid="input-buyer-email"
          />
        </div>
        <div>
          <Label>Phone</Label>
          <Input
            value={formData.phone}
            onChange={(e) => setFormData((p) => ({ ...p, phone: e.target.value }))}
            placeholder="(555) 123-4567"
            data-testid="input-buyer-phone"
          />
        </div>
      </div>
      <div>
        <Label>Preferred Property Types</Label>
        <div className="flex flex-wrap gap-2 mt-2">
          {propertyTypeOptions.map((type) => (
            <Badge
              key={type}
              variant={formData.preferredPropertyTypes.includes(type) ? "default" : "outline"}
              className="cursor-pointer"
              onClick={() => {
                const types = formData.preferredPropertyTypes.includes(type)
                  ? formData.preferredPropertyTypes.filter((t) => t !== type)
                  : [...formData.preferredPropertyTypes, type];
                setFormData((p) => ({ ...p, preferredPropertyTypes: types }));
              }}
            >
              {type}
            </Badge>
          ))}
        </div>
      </div>
      <div>
        <Label>Preferred Areas (comma-separated)</Label>
        <Input
          value={formData.preferredAreas}
          onChange={(e) => setFormData((p) => ({ ...p, preferredAreas: e.target.value }))}
          placeholder="Orlando, Tampa, Miami"
          data-testid="input-buyer-areas"
        />
      </div>
      <div>
        <Label>Zip Codes (comma-separated)</Label>
        <Input
          value={formData.zipCodes}
          onChange={(e) => setFormData((p) => ({ ...p, zipCodes: e.target.value }))}
          placeholder="32801, 33602"
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <Label>Min Budget</Label>
          <Input
            type="number"
            value={formData.minBudget}
            onChange={(e) => setFormData((p) => ({ ...p, minBudget: e.target.value }))}
            placeholder="50000"
            data-testid="input-buyer-min-budget"
          />
        </div>
        <div>
          <Label>Max Budget</Label>
          <Input
            type="number"
            value={formData.maxBudget}
            onChange={(e) => setFormData((p) => ({ ...p, maxBudget: e.target.value }))}
            placeholder="500000"
            data-testid="input-buyer-max-budget"
          />
        </div>
        <div>
          <Label>Deals/Month</Label>
          <Input
            type="number"
            value={formData.dealsPerMonth}
            onChange={(e) => setFormData((p) => ({ ...p, dealsPerMonth: e.target.value }))}
            placeholder="5"
            data-testid="input-buyer-deals-per-month"
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <Label>Min Beds</Label>
          <Input
            type="number"
            value={formData.minBeds}
            onChange={(e) => setFormData((p) => ({ ...p, minBeds: e.target.value }))}
            placeholder="2"
          />
        </div>
        <div>
          <Label>Max Beds</Label>
          <Input
            type="number"
            value={formData.maxBeds}
            onChange={(e) => setFormData((p) => ({ ...p, maxBeds: e.target.value }))}
            placeholder="5"
          />
        </div>
      </div>
      <div className={`p-3 rounded-lg border-2 ${formData.proofOfFunds ? "border-primary bg-primary/10" : "border-border"}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Switch
              checked={formData.proofOfFunds}
              onCheckedChange={(checked) => setFormData((p) => ({ ...p, proofOfFunds: checked }))}
              data-testid="switch-proof-of-funds"
            />
            <div>
              <Label className="font-semibold">Luxe Verified</Label>
              <p className="text-xs text-muted-foreground">Mark when buyer has submitted proof of funds</p>
            </div>
          </div>
          {formData.proofOfFunds && (
            <Badge className="bg-primary text-primary-foreground hover:bg-primary/90 border-0">
              <CheckCircle className="h-3 w-3 mr-1" /> Verified
            </Badge>
          )}
        </div>
        {formData.proofOfFunds && (
          <div className="mt-3">
            <Label className="text-xs">Verification Notes</Label>
            <Input
              value={formData.proofOfFundsNotes}
              onChange={(e) => setFormData((p) => ({ ...p, proofOfFundsNotes: e.target.value }))}
              placeholder="Bank statement received, credit line letter, etc."
              className="mt-1"
              data-testid="input-pof-notes"
            />
          </div>
        )}
      </div>
      <div className="flex items-center gap-2">
        <Switch checked={formData.isVip} onCheckedChange={(checked) => setFormData((p) => ({ ...p, isVip: checked }))} data-testid="switch-vip" />
        <Label>VIP Buyer</Label>
      </div>
      <div>
        <Label>Tags (comma-separated)</Label>
        <Input
          value={formData.tags}
          onChange={(e) => setFormData((p) => ({ ...p, tags: e.target.value }))}
          placeholder="cash buyer, quick close, rehab"
          data-testid="input-buyer-tags"
        />
      </div>
      <div>
        <Label>Notes</Label>
        <Textarea
          value={formData.notes}
          onChange={(e) => setFormData((p) => ({ ...p, notes: e.target.value }))}
          placeholder="Additional notes about this buyer..."
          data-testid="textarea-buyer-notes"
        />
      </div>
      <Button className="w-full" onClick={onSubmit} disabled={!formData.name || isPending} data-testid="button-save-buyer">
        {isEdit ? "Update Buyer" : "Add Buyer"}
      </Button>
    </div>
  );
}

interface BuyerSmsMessage {
  id: number;
  direction: string | null;
  fromNumber: string | null;
  toNumber: string | null;
  body: string | null;
  status: string | null;
  createdAt: string;
}

function BuyerSmsPanel({ buyer, onBuyerChange }: { buyer: Buyer; onBuyerChange: (b: Buyer) => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: [`/api/buyers/${buyer.id}/sms-thread`],
    enabled: !!buyer?.id,
  });
  const messages: BuyerSmsMessage[] = (data as any)?.messages ?? [];
  const isDnc = !!buyer.doNotCall;

  const sendMutation = useMutation({
    mutationFn: (body: string) =>
      apiRequest("POST", "/api/telephony/sms", {
        to: buyer.phone,
        body,
        metadata: { buyerId: buyer.id },
      }),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: [`/api/buyers/${buyer.id}/sms-thread`] });
      toast({ title: "SMS sent" });
    },
    onError: (err: any) => {
      const description =
        err?.status === 403
          ? "This buyer is marked do-not-call. Opt them back in to text again."
          : err?.message || "Failed to send SMS";
      toast({ title: "SMS failed", description, variant: "destructive" });
    },
  });

  const optInMutation = useMutation({
    mutationFn: () => apiRequest("PATCH", `/api/buyers/${buyer.id}`, { doNotCall: false }),
    onSuccess: async (res) => {
      const updated = (await res.json().catch(() => null)) as Buyer | null;
      if (updated) onBuyerChange(updated);
      queryClient.invalidateQueries({ queryKey: ["/api/buyers"] });
      toast({ title: "Buyer opted back in to SMS" });
    },
    onError: () => toast({ title: "Could not update DNC status", variant: "destructive" }),
  });

  return (
    <div className="space-y-3">
      {isDnc && (
        <div className="flex items-center justify-between rounded-lg border border-destructive/40 bg-destructive/10 p-3">
          <div className="flex items-center gap-2">
            <Badge variant="destructive" data-testid="badge-buyer-dnc">DNC</Badge>
            <p className="text-xs text-muted-foreground">
              This buyer opted out of SMS{buyer.dncUpdatedAt ? ` on ${new Date(buyer.dncUpdatedAt).toLocaleDateString()}` : ""}.
            </p>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => optInMutation.mutate()}
            disabled={optInMutation.isPending}
            data-testid="button-buyer-opt-in"
          >
            Opt back in
          </Button>
        </div>
      )}

      <ScrollArea className="h-[220px] border rounded-md p-3">
        <div className="space-y-2">
          {isLoading ? (
            <p className="text-center text-sm text-muted-foreground py-4">Loading messages…</p>
          ) : messages.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-4">No SMS yet with this buyer</p>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex min-w-0 ${m.direction === "outbound" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`min-w-0 max-w-[80%] rounded-lg px-3 py-2 text-sm ${
                    m.direction === "outbound" ? "bg-primary text-primary-foreground" : "bg-muted"
                  }`}
                >
                  <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{m.body}</p>
                  <p className={`text-[10px] mt-1 ${m.direction === "outbound" ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                    {new Date(m.createdAt).toLocaleString()}
                    {m.status && m.status !== "received" ? ` · ${m.status}` : ""}
                  </p>
                </div>
              </div>
            ))
          )}
        </div>
      </ScrollArea>

      {!buyer.phone ? (
        <p className="text-sm text-muted-foreground">Add a phone number to this buyer to send SMS.</p>
      ) : (
        <div className="flex gap-2">
          <Input
            placeholder={isDnc ? "Buyer opted out — opt them back in to text" : `Text ${buyer.phone}…`}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            disabled={isDnc || sendMutation.isPending}
            onKeyDown={(e) => {
              if (e.key === "Enter" && draft.trim() && !isDnc) sendMutation.mutate(draft.trim());
            }}
            data-testid="input-buyer-sms"
          />
          <Button
            size="icon"
            onClick={() => draft.trim() && sendMutation.mutate(draft.trim())}
            disabled={isDnc || !draft.trim() || sendMutation.isPending}
            data-testid="button-send-buyer-sms"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

export default function Buyers() {
  const { slug: activeProgram, garden, program } = useActiveProgramConfig();
  const partnersLabel = garden ? "Partners (All Programs)" : programLabel(program, "partners");
  const partnerLabel = garden ? "Partner" : programLabel(program, "partner");
  const { toast } = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedBuyer, setSelectedBuyer] = useState<Buyer | null>(null);
  const [isBuyerSheetOpen, setIsBuyerSheetOpen] = useState(false);
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isQuickLogOpen, setIsQuickLogOpen] = useState(false);
  const [commType, setCommType] = useState("call");
  const [commSubject, setCommSubject] = useState("");
  const [commContent, setCommContent] = useState("");

  const [formData, setFormData] = useState({
    name: "",
    company: "",
    email: "",
    phone: "",
    preferredPropertyTypes: [] as string[],
    preferredAreas: "",
    zipCodes: "",
    minBudget: "",
    maxBudget: "",
    minBeds: "",
    maxBeds: "",
    dealsPerMonth: "",
    proofOfFunds: false,
    proofOfFundsNotes: "",
    isVip: false,
    notes: "",
    tags: ""
  });

  const { data: buyers = [], isLoading } = useQuery<Buyer[]>({
    queryKey: [`/api/buyers?program=${encodeURIComponent(activeProgram)}`],
  });

  const buyerIdFromQuery = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = params.get("buyerId") || params.get("highlight") || "";
      const id = parseInt(String(raw || ""), 10);
      return Number.isFinite(id) ? id : null;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!buyerIdFromQuery) return;
    const found = buyers.find((b) => b.id === buyerIdFromQuery);
    if (found) setSelectedBuyer(found);
  }, [buyerIdFromQuery, buyers]);

  const { data: communications = [] } = useQuery<BuyerCommunication[]>({
    queryKey: [`/api/buyers/${selectedBuyer?.id}/communications`],
    enabled: !!selectedBuyer,
  });

  const createBuyerMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("POST", "/api/buyers", { ...data, programSlug: garden ? "wholesaling" : activeProgram });
    },
    // The server only returns 201 when the row is confirmed persisted (audit C2);
    // any failure throws and lands in onError with a real error message.
    onSuccess: async (res: any) => {
      let createdId: number | null = null;
      try {
        const json = await res?.json?.();
        createdId = typeof json?.id === "number" ? json.id : null;
      } catch {
        createdId = null;
      }
      queryClient.invalidateQueries({ queryKey: ["/api/buyers"] });
      setIsAddDialogOpen(false);
      resetForm();
      toast({
        title: "Buyer added successfully",
        description: createdId ? `Record #${createdId} saved.` : undefined,
      });
    },
    onError: (error: any) => {
      toast({ title: "Error adding buyer", description: error.message, variant: "destructive" });
    }
  });

  const updateBuyerMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: any }) => {
      return apiRequest("PATCH", `/api/buyers/${id}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/buyers"] });
      setIsEditDialogOpen(false);
      setSelectedBuyer(null);
      resetForm();
      toast({ title: "Buyer updated successfully" });
    },
    onError: (error: any) => {
      toast({ title: "Error updating buyer", description: error.message, variant: "destructive" });
    }
  });

  const deleteBuyerMutation = useMutation({
    mutationFn: async (id: number) => {
      return apiRequest("DELETE", `/api/buyers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/buyers"] });
      setSelectedBuyer(null);
      toast({ title: "Buyer deleted" });
    },
    onError: (error: any) => {
      toast({ title: "Error deleting buyer", description: error.message, variant: "destructive" });
    }
  });

  const addCommunicationMutation = useMutation({
    mutationFn: async (data: any) => {
      return apiRequest("POST", `/api/buyers/${selectedBuyer?.id}/communications`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/buyers/${selectedBuyer?.id}/communications`] });
      setCommType("call");
      setCommSubject("");
      setCommContent("");
      toast({ title: "Communication logged" });
    },
    onError: (error: any) => {
      toast({ title: "Error logging communication", description: error.message, variant: "destructive" });
    }
  });

  // Buyer pipeline status change (validated transitions + audit server-side).
  const statusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number; status: string }) => {
      return apiRequest("POST", `/api/buyers/${id}/status`, { status });
    },
    onSuccess: async (res: any) => {
      const updated = await res.json().catch(() => null);
      if (updated?.id) setSelectedBuyer((prev) => (prev && prev.id === updated.id ? { ...prev, ...updated } : prev));
      queryClient.invalidateQueries({ queryKey: ["/api/buyers"] });
      toast({ title: "Buyer status updated" });
    },
    onError: async (error: any) => {
      let message = error?.message || "Failed to update status";
      try {
        const body = typeof error?.response?.text === "string" ? JSON.parse(error.response.text) : null;
        if (body?.message) message = body.message;
      } catch { /* keep default */ }
      toast({ title: "Status change blocked", description: message, variant: "destructive" });
    },
  });

  const startDialerCall = (buyer: Buyer) => {
    if (buyer.doNotCall || buyer.buyerStatus === "do_not_contact") {
      toast({ title: "Buyer is Do-Not-Contact", description: "Dialing is blocked until an admin opts them back in.", variant: "destructive" });
      return;
    }
    setLocation(`/dialer?buyer=${buyer.id}`);
  };

  const resetForm = () => {
    setFormData({
      name: "",
      company: "",
      email: "",
      phone: "",
      preferredPropertyTypes: [],
      preferredAreas: "",
      zipCodes: "",
      minBudget: "",
      maxBudget: "",
      minBeds: "",
      maxBeds: "",
      dealsPerMonth: "",
      proofOfFunds: false,
      proofOfFundsNotes: "",
      isVip: false,
      notes: "",
      tags: ""
    });
  };

  const handleEditClick = (buyer: Buyer) => {
    setFormData({
      name: buyer.name,
      company: buyer.company || "",
      email: buyer.email || "",
      phone: buyer.phone || "",
      preferredPropertyTypes: buyer.preferredPropertyTypes || [],
      preferredAreas: buyer.preferredAreas?.join(", ") || "",
      zipCodes: (buyer as any).zipCodes?.join(", ") || "",
      minBudget: buyer.minBudget || "",
      maxBudget: buyer.maxBudget || "",
      minBeds: (buyer as any).minBeds?.toString() || "",
      maxBeds: (buyer as any).maxBeds?.toString() || "",
      dealsPerMonth: buyer.dealsPerMonth?.toString() || "",
      proofOfFunds: buyer.proofOfFunds || false,
      proofOfFundsNotes: buyer.proofOfFundsNotes || "",
      isVip: buyer.isVip || false,
      notes: buyer.notes || "",
      tags: buyer.tags?.join(", ") || ""
    });
    setSelectedBuyer(buyer);
    setIsEditDialogOpen(true);
  };

  const handleSubmit = (isEdit: boolean) => {
    const buyerData: any = {
      name: formData.name,
      company: formData.company || null,
      email: formData.email || null,
      phone: formData.phone || null,
      preferredPropertyTypes: formData.preferredPropertyTypes.length > 0 ? formData.preferredPropertyTypes : null,
      preferredAreas: formData.preferredAreas ? formData.preferredAreas.split(",").map(s => s.trim()) : null,
      zipCodes: formData.zipCodes ? formData.zipCodes.split(",").map(s => s.trim()).filter(Boolean) : null,
      minBudget: formData.minBudget || null,
      maxBudget: formData.maxBudget || null,
      minBeds: formData.minBeds ? parseInt(formData.minBeds) : null,
      maxBeds: formData.maxBeds ? parseInt(formData.maxBeds) : null,
      propertyTypes: formData.preferredPropertyTypes.length > 0 ? formData.preferredPropertyTypes : null,
      dealsPerMonth: formData.dealsPerMonth ? parseInt(formData.dealsPerMonth) : null,
      proofOfFunds: formData.proofOfFunds,
      isVip: formData.isVip,
      notes: formData.notes || null,
      tags: formData.tags ? formData.tags.split(",").map(s => s.trim()) : null
    };
    
    if (formData.proofOfFunds) {
      buyerData.proofOfFundsNotes = formData.proofOfFundsNotes || null;
      if (!isEdit || (isEdit && selectedBuyer && !selectedBuyer.proofOfFundsVerifiedAt)) {
        buyerData.proofOfFundsVerifiedAt = new Date().toISOString();
      }
    } else {
      buyerData.proofOfFundsNotes = null;
      buyerData.proofOfFundsVerifiedAt = null;
    }

    if (isEdit && selectedBuyer) {
      updateBuyerMutation.mutate({ id: selectedBuyer.id, data: buyerData });
    } else {
      createBuyerMutation.mutate(buyerData);
    }
  };

  const handleLogCommunication = () => {
    if (!selectedBuyer || !user) return;
    addCommunicationMutation.mutate({
      userId: user.id,
      type: commType,
      subject: commSubject || null,
      content: commContent || null,
      direction: "outbound"
    });
  };

  const filteredBuyers = buyers.filter(buyer => 
    buyer.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    buyer.company?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    buyer.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const vipBuyers = filteredBuyers.filter(b => b.isVip);
  const activeBuyers = filteredBuyers.filter(b => b.status === "active");

  const formatCurrency = (value: string | null) => {
    if (!value) return "-";
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(parseFloat(value));
  };

  return (
    <Layout>
      <div className="flex flex-col gap-2 mb-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight flex items-center gap-2" data-testid="page-title">
              <Users className="h-8 w-8 text-primary" />
              {partnersLabel}
            </h1>
            <p className="text-muted-foreground">Manage your {partnerLabel.toLowerCase()} relationships and track deals</p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <CrmImportExportDialog entityType="buyer" />
            <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
              <DialogTrigger asChild>
                <Button data-testid="button-add-buyer">
                  <Plus className="h-4 w-4 mr-2" /> Add {partnerLabel}
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Add New {partnerLabel}</DialogTitle>
                  <DialogDescription>Add a cash buyer to your network</DialogDescription>
                </DialogHeader>
                <BuyerForm formData={formData} setFormData={setFormData} onSubmit={() => handleSubmit(false)} isPending={createBuyerMutation.isPending || updateBuyerMutation.isPending} />
              </DialogContent>
            </Dialog>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-6">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total {partnersLabel}</p>
                <p className="text-2xl font-bold">{buyers.length}</p>
              </div>
              <Users className="h-8 w-8 text-primary opacity-80" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">VIP {partnersLabel}</p>
                <p className="text-2xl font-bold">{vipBuyers.length}</p>
              </div>
              <Star className="h-8 w-8 text-yellow-500 opacity-80" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Active {partnersLabel}</p>
                <p className="text-2xl font-bold">{activeBuyers.length}</p>
              </div>
              <CheckCircle className="h-8 w-8 text-green-500 opacity-80" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">Total Revenue</p>
                <p className="text-2xl font-bold">
                  {formatCurrency(buyers.reduce((sum, b) => sum + parseFloat(b.totalRevenue || "0"), 0).toString())}
                </p>
              </div>
              <TrendingUp className="h-8 w-8 text-green-500 opacity-80" />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Buyer List</CardTitle>
                <div className="relative w-64">
                  <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search buyers..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-9"
                    data-testid="input-search-buyers"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="text-center py-8 text-muted-foreground">Loading buyers...</div>
              ) : filteredBuyers.length === 0 ? (
                <div className="text-center py-8 text-muted-foreground">
                  <Users className="h-12 w-12 mx-auto mb-3 opacity-50" />
                  <p>No buyers found</p>
                  <p className="text-sm">Add your first cash buyer to get started</p>
                </div>
              ) : (
                <ScrollArea className="h-[500px]">
                  <div className="space-y-3">
                    {filteredBuyers.map((buyer) => (
                      <div
                        key={buyer.id}
                        className={`p-4 rounded-lg border cursor-pointer transition-colors ${
                          selectedBuyer?.id === buyer.id ? "bg-primary/10 border-primary" : "hover:bg-muted"
                        }`}
                        onClick={() => {
                          setSelectedBuyer(buyer);
                          setIsBuyerSheetOpen(true);
                        }}
                        data-testid={`buyer-card-${buyer.id}`}
                      >
                        <div className="flex items-start justify-between">
                          <div className="flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold">{buyer.name}</span>
                              <Badge className={buyerStatusColor(buyer.buyerStatus)} data-testid={`badge-buyer-status-${buyer.id}`}>
                                {formatBuyerStatus(buyer.buyerStatus)}
                              </Badge>
                              {buyer.isVip && (
                                <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                                  <Star className="h-3 w-3 mr-1" /> VIP
                                </Badge>
                              )}
                              {buyer.proofOfFunds && (
                                <Badge className="bg-primary text-primary-foreground hover:bg-primary/90 border-0">
                                  <CheckCircle className="h-3 w-3 mr-1" /> Luxe Verified
                                </Badge>
                              )}
                            </div>
                            {buyer.company && (
                              <p className="text-sm text-muted-foreground flex items-center gap-1">
                                <Building2 className="h-3 w-3" /> {buyer.company}
                              </p>
                            )}
                            <div className="flex items-center gap-4 mt-2 text-sm text-muted-foreground">
                              {buyer.phone && (
                                <span className="flex items-center gap-1">
                                  <Phone className="h-3 w-3" /> {buyer.phone}
                                </span>
                              )}
                              {buyer.email && (
                                <span className="flex items-center gap-1">
                                  <Mail className="h-3 w-3" /> {buyer.email}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-medium">
                              {formatCurrency(buyer.minBudget)} - {formatCurrency(buyer.maxBudget)}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {buyer.totalDeals || 0} deals closed
                            </p>
                          </div>
                        </div>
                        {buyer.preferredPropertyTypes && buyer.preferredPropertyTypes.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-2">
                            {buyer.preferredPropertyTypes.map((type, i) => (
                              <Badge key={i} variant="outline" className="text-xs">
                                {type}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-1">
          {selectedBuyer ? (
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-lg">Buyer Details</CardTitle>
                  <div className="flex gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => handleEditClick(selectedBuyer)}
                      data-testid="button-edit-buyer"
                    >
                      <Edit className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        if (confirm("Delete this buyer?")) {
                          deleteBuyerMutation.mutate(selectedBuyer.id);
                        }
                      }}
                      data-testid="button-delete-buyer"
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <Tabs defaultValue="info">
                  <TabsList className="w-full grid grid-cols-4 sm:grid-cols-7 gap-1 p-1">
                    <TabsTrigger value="info" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Info</TabsTrigger>
                    <TabsTrigger value="calls" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Calls</TabsTrigger>
                    <TabsTrigger value="comms" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Communications</TabsTrigger>
                    <TabsTrigger value="sms" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">
                      SMS
                      {selectedBuyer.doNotCall ? (
                        <Badge variant="destructive" className="ml-1 text-[10px] px-1 py-0">DNC</Badge>
                      ) : null}
                    </TabsTrigger>
                    <TabsTrigger value="tasks" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Tasks</TabsTrigger>
                    <TabsTrigger value="scripts" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Scripts</TabsTrigger>
                    <TabsTrigger value="qualify" className="data-[state=active]:bg-primary data-[state=active]:text-primary-foreground">Qualify</TabsTrigger>
                  </TabsList>

                  <div className="relative mt-4 min-h-[200px] rounded-lg border border-border/50 bg-card p-4">
                  <TabsContent value="info" className="mt-0 space-y-4">
                    <div>
                      <h3 className="font-semibold flex items-center gap-2">
                        {selectedBuyer.name}
                        {selectedBuyer.isVip && <Star className="h-4 w-4 text-yellow-500" />}
                      </h3>
                      {selectedBuyer.company && (
                        <p className="text-sm text-muted-foreground">{selectedBuyer.company}</p>
                      )}
                      {selectedBuyer.proofOfFunds && (
                        <div className="mt-2">
                          <Badge className="bg-primary text-primary-foreground hover:bg-primary/90 border-0">
                            <CheckCircle className="h-3 w-3 mr-1" /> Luxe Verified
                          </Badge>
                          {selectedBuyer.proofOfFundsVerifiedAt && (
                            <p className="text-xs text-muted-foreground mt-1">
                              Verified {new Date(selectedBuyer.proofOfFundsVerifiedAt).toLocaleDateString()}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 text-sm">
                      {selectedBuyer.phone && (
                        <div className="flex items-center gap-2">
                          <Phone className="h-4 w-4 text-muted-foreground" />
                          <a href={`tel:${selectedBuyer.phone}`} className="text-primary hover:underline">
                            {selectedBuyer.phone}
                          </a>
                        </div>
                      )}
                      {selectedBuyer.email && (
                        <div className="flex items-center gap-2">
                          <Mail className="h-4 w-4 text-muted-foreground" />
                          <a href={`mailto:${selectedBuyer.email}`} className="text-primary hover:underline">
                            {selectedBuyer.email}
                          </a>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-xs text-muted-foreground">Pipeline Status</Label>
                        <select
                          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                          value={selectedBuyer.buyerStatus || "new"}
                          onChange={(e) => statusMutation.mutate({ id: selectedBuyer.id, status: e.target.value })}
                          disabled={statusMutation.isPending}
                          data-testid="select-buyer-status"
                        >
                          {BUYER_PIPELINE.map((s) => (
                            <option key={s.value} value={s.value}>{s.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground">Last Call Disposition</Label>
                        <p className="text-sm font-medium pt-2">{formatDisposition(selectedBuyer.lastCallDisposition)}</p>
                      </div>
                    </div>

                    {selectedBuyer.nextAction ? (
                      <div className="rounded-md border border-border p-2 text-sm">
                        <p className="text-xs text-muted-foreground">Next action</p>
                        <p className="font-medium">{selectedBuyer.nextAction}</p>
                        {selectedBuyer.nextActionAt ? (
                          <p className="text-xs text-muted-foreground">Due {new Date(selectedBuyer.nextActionAt).toLocaleString()}</p>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => startDialerCall(selectedBuyer)} data-testid="button-call-buyer">
                        <Phone className="h-4 w-4 mr-1" /> Call (CRM Dialer)
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setIsQuickLogOpen(true)} data-testid="button-quick-log-call">
                        <MessageSquare className="h-4 w-4 mr-1" /> Quick Log Call
                      </Button>
                      {selectedBuyer.interestLevel ? (
                        <Badge variant="secondary" className="ml-auto">Interest: {selectedBuyer.interestLevel}</Badge>
                      ) : null}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-3 bg-muted/50 rounded-lg">
                      <div>
                        <p className="text-xs text-muted-foreground">Budget Range</p>
                        <p className="font-medium text-sm">
                          {formatCurrency(selectedBuyer.minBudget)} - {formatCurrency(selectedBuyer.maxBudget)}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Deals/Month</p>
                        <p className="font-medium text-sm">{selectedBuyer.dealsPerMonth || "-"}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Total Deals</p>
                        <p className="font-medium text-sm">{selectedBuyer.totalDeals || 0}</p>
                      </div>
                      <div>
                        <p className="text-xs text-muted-foreground">Total Revenue</p>
                        <p className="font-medium text-sm">{formatCurrency(selectedBuyer.totalRevenue)}</p>
                      </div>
                    </div>

                    {selectedBuyer.preferredAreas && selectedBuyer.preferredAreas.length > 0 && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">Preferred Areas</p>
                        <div className="flex flex-wrap gap-1">
                          {selectedBuyer.preferredAreas.map((area, i) => (
                            <Badge key={i} variant="secondary" className="text-xs">{area}</Badge>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedBuyer.notes && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">Notes</p>
                        <p className="text-sm">{selectedBuyer.notes}</p>
                      </div>
                    )}
                  </TabsContent>

                  <TabsContent value="calls" className="mt-0">
                    <BuyerCallHistory buyerId={selectedBuyer.id} />
                  </TabsContent>
                  <TabsContent value="comms" className="mt-0">
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <Select value={commType} onValueChange={setCommType}>
                            <SelectTrigger className="w-24" data-testid="select-comm-type">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="call">Call</SelectItem>
                              <SelectItem value="text">Text</SelectItem>
                              <SelectItem value="email">Email</SelectItem>
                              <SelectItem value="meeting">Meeting</SelectItem>
                            </SelectContent>
                          </Select>
                          <Input
                            placeholder="Subject..."
                            value={commSubject}
                            onChange={(e) => setCommSubject(e.target.value)}
                            className="flex-1"
                            data-testid="input-comm-subject"
                          />
                        </div>
                        <Textarea
                          placeholder="Log your communication..."
                          value={commContent}
                          onChange={(e) => setCommContent(e.target.value)}
                          className="min-h-[80px]"
                          data-testid="textarea-comm-content"
                        />
                        <Button 
                          size="sm" 
                          className="w-full"
                          onClick={handleLogCommunication}
                          disabled={addCommunicationMutation.isPending}
                          data-testid="button-log-comm"
                        >
                          <Send className="h-4 w-4 mr-2" /> Log Communication
                        </Button>
                      </div>

                      <ScrollArea className="h-[200px]">
                        <div className="space-y-2">
                          {communications.length === 0 ? (
                            <p className="text-center text-sm text-muted-foreground py-4">
                              No communications logged
                            </p>
                          ) : (
                            communications.map((comm) => (
                              <div key={comm.id} className="p-2 border rounded-lg text-sm">
                                <div className="flex items-center justify-between">
                                  <Badge variant="outline" className="text-xs capitalize">
                                    {comm.type}
                                  </Badge>
                                  <span className="text-xs text-muted-foreground">
                                    {new Date(comm.createdAt).toLocaleDateString()}
                                  </span>
                                </div>
                                {comm.subject && <p className="font-medium mt-1">{comm.subject}</p>}
                                {comm.content && <p className="text-muted-foreground">{comm.content}</p>}
                              </div>
                            ))
                          )}
                        </div>
                      </ScrollArea>
                    </div>
                  </TabsContent>

                  <TabsContent value="sms" className="mt-0">
                    <BuyerSmsPanel buyer={selectedBuyer} onBuyerChange={setSelectedBuyer} />
                  </TabsContent>

                  <TabsContent value="tasks" className="mt-0">
                    <EntityTasksWidget entityType="buyer" entityId={selectedBuyer.id} />
                  </TabsContent>
                  <TabsContent value="scripts" className="mt-0">
                    <BuyerScriptsPanel />
                  </TabsContent>
                  <TabsContent value="qualify" className="mt-0">
                    <BuyerQualificationPanel buyerId={selectedBuyer.id} />
                  </TabsContent>
                  </div>
                </Tabs>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardContent className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <Users className="h-12 w-12 mb-3 opacity-50" />
                <p className="font-medium">Select a buyer</p>
                <p className="text-sm">Click on a buyer to view details</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Sheet open={isBuyerSheetOpen} onOpenChange={setIsBuyerSheetOpen}>
        <SheetContent className="sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>{selectedBuyer ? selectedBuyer.name : "Buyer Profile"}</SheetTitle>
          </SheetHeader>
          {selectedBuyer ? (
            <div className="mt-6 space-y-4">
              <div className="flex items-center gap-2">
                {selectedBuyer.isVip && (
                  <Badge variant="secondary" className="bg-yellow-100 text-yellow-800">
                    <Star className="h-3 w-3 mr-1" /> VIP
                  </Badge>
                )}
                {selectedBuyer.proofOfFunds && (
                  <Badge className="bg-primary text-primary-foreground hover:bg-primary/90 border-0">
                    <CheckCircle className="h-3 w-3 mr-1" /> Luxe Verified
                  </Badge>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-muted-foreground">Phone</div>
                  <div className="font-medium">{selectedBuyer.phone || "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Email</div>
                  <div className="font-medium">{selectedBuyer.email || "—"}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Budget</div>
                  <div className="font-medium">
                    {formatCurrency(selectedBuyer.minBudget)} - {formatCurrency(selectedBuyer.maxBudget)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground">Deals/Month</div>
                  <div className="font-medium">{selectedBuyer.dealsPerMonth || "—"}</div>
                </div>
              </div>

              {selectedBuyer.preferredPropertyTypes && selectedBuyer.preferredPropertyTypes.length > 0 && (
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Preferred Property Types</div>
                  <div className="flex flex-wrap gap-1">
                    {selectedBuyer.preferredPropertyTypes.map((t, i) => (
                      <Badge key={i} variant="outline" className="text-xs">
                        {t}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {selectedBuyer.preferredAreas && selectedBuyer.preferredAreas.length > 0 && (
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Preferred Areas</div>
                  <div className="flex flex-wrap gap-1">
                    {selectedBuyer.preferredAreas.map((a, i) => (
                      <Badge key={i} variant="secondary" className="text-xs">
                        {a}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {selectedBuyer.notes && (
                <div>
                  <div className="text-xs text-muted-foreground mb-1">Notes</div>
                  <div className="whitespace-pre-wrap text-sm border rounded-md p-3 bg-muted/30">{selectedBuyer.notes}</div>
                </div>
              )}

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    setIsBuyerSheetOpen(false);
                    handleEditClick(selectedBuyer);
                  }}
                >
                  Edit
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={() => {
                    if (confirm("Delete this buyer?")) {
                      deleteBuyerMutation.mutate(selectedBuyer.id);
                      setIsBuyerSheetOpen(false);
                    }
                  }}
                >
                  Delete
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-6 text-sm text-muted-foreground">Select a buyer to view details.</div>
          )}
        </SheetContent>
      </Sheet>

      <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Buyer</DialogTitle>
            <DialogDescription>Update buyer information</DialogDescription>
          </DialogHeader>
          <BuyerForm formData={formData} setFormData={setFormData} isEdit onSubmit={() => handleSubmit(true)} isPending={createBuyerMutation.isPending || updateBuyerMutation.isPending} />
        </DialogContent>
      </Dialog>

      <QuickLogCallDialog buyer={selectedBuyer} open={isQuickLogOpen} onOpenChange={setIsQuickLogOpen} />
    </Layout>
  );
}
