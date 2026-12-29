import { useEffect, useMemo, useRef, useState } from "react";
import { Layout } from "@/components/layout/Layout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FileText, Download, Plus, Eye, Save, FileSignature, CheckCircle, Send, Clock, DollarSign, ChevronRight, ArrowRight, Trash2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { isTemplateUsable, parseContractGeneratorSearch, withTemplateSelection } from "@/lib/contract-generator-params";
import { PaginatedLetterView } from "@/components/contracts/PaginatedLetterView";
import { contractPreviewText, unresolvedMergeFields } from "@shared/contract-merge";

function Row({ label, value }: { label: string; value: any }) {
  return (
    <div className="flex justify-between gap-4 border-b border-border/60 py-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right">{value === "" || value == null ? "—" : String(value)}</span>
    </div>
  );
}

const statusColors: Record<string, string> = {
  draft: "bg-gray-500",
  sent: "bg-blue-500", 
  executed: "bg-green-500",
  closed: "bg-purple-500",
};

export default function ContractGenerator() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [location, setLocation] = useLocation();
  const [activeTab, setActiveTab] = useState("list");
  // Single source of truth for the template selected in the Create tab.
  // "Use" on the Templates tab and the ?templateId= URL param both write here.
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const deepLink = useMemo(() => parseContractGeneratorSearch(window.location.search), [location]);

  useEffect(() => {
    if (deepLink.tab) setActiveTab(deepLink.tab);
  }, [deepLink.tab]);

  // Deep-linked template selection (?templateId=) wins on load.
  useEffect(() => {
    if (deepLink.templateId) setSelectedTemplateId(deepLink.templateId);
  }, [deepLink.templateId]);

  // Fetch contracts
  const { data: contracts = [], isLoading: contractsLoading } = useQuery<any[]>({
    queryKey: ['/api/contract-documents'],
  });

  // Fetch templates
  const { data: templates = [], isLoading: templatesLoading } = useQuery<any[]>({
    queryKey: ['/api/contract-templates'],
  });

  // Fetch LOIs
  const { data: lois = [], isLoading: loisLoading } = useQuery<any[]>({
    queryKey: ['/api/lois'],
  });

  // Fetch properties for dropdown
  const { data: properties = [] } = useQuery<any[]>({
    queryKey: ['/api/properties'],
  });

  const contractsForList = useMemo(() => {
    if (!deepLink.statusIn?.length) return contracts;
    const set = new Set(deepLink.statusIn);
    return (contracts || []).filter((c: any) => set.has(String(c?.status || "")));
  }, [contracts, deepLink.statusIn]);

  return (
    <Layout>
      <div className="p-4 md:p-8 space-y-6">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-2xl md:text-4xl font-display font-bold text-foreground mb-2" data-testid="page-title">
              Document Management
            </h1>
            <p className="text-muted-foreground">
              Create and manage contracts, templates, and letters of intent
            </p>
          </div>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList className="grid w-full grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 lg:w-auto">
            <TabsTrigger value="list" data-testid="tab-contracts">
              <FileText className="w-4 h-4 mr-1 sm:mr-2" />
              Contracts
            </TabsTrigger>
            <TabsTrigger value="create" data-testid="tab-create">
              <Plus className="w-4 h-4 mr-1 sm:mr-2" />
              Create New
            </TabsTrigger>
            <TabsTrigger value="closing" data-testid="tab-closing">
              <CheckCircle className="w-4 h-4 mr-1 sm:mr-2" />
              Closing
            </TabsTrigger>
            <TabsTrigger value="templates" data-testid="tab-templates">
              <FileSignature className="w-4 h-4 mr-1 sm:mr-2" />
              Templates
            </TabsTrigger>
            <TabsTrigger value="lois" data-testid="tab-lois">
              <FileText className="w-4 h-4 mr-1 sm:mr-2" />
              LOIs
            </TabsTrigger>
          </TabsList>

          {/* Contracts List Tab */}
          <TabsContent value="list" className="space-y-4">
            <ContractsList
              contracts={contractsForList}
              isLoading={contractsLoading}
              onCreateNew={() => setActiveTab("create")}
              statusInFilter={deepLink.statusIn}
              onClearFilter={() => setLocation("/contracts?tab=list")}
            />
          </TabsContent>
          
          {/* Closing Tab */}
          <TabsContent value="closing" className="space-y-4">
            <ClosingModule contracts={contracts} properties={properties} />
          </TabsContent>

          {/* Create Contract Tab */}
          <TabsContent value="create" className="space-y-4">
            <ContractCreator
              templates={templates}
              properties={properties}
              initialPropertyId={deepLink.propertyId || undefined}
              selectedTemplateId={selectedTemplateId}
              onTemplateChange={setSelectedTemplateId}
            />
          </TabsContent>

          {/* Templates Tab */}
          <TabsContent value="templates" className="space-y-4">
            <TemplatesManager
              templates={templates}
              isLoading={templatesLoading}
              onUseTemplate={(id: string) => {
                setSelectedTemplateId(id);
                setActiveTab("create");
                // Keep the selection in the URL so it survives refresh and stays deep-linkable.
                setLocation(`/contract-generator${withTemplateSelection(window.location.search, id)}`);
              }}
            />
          </TabsContent>

          {/* LOIs Tab */}
          <TabsContent value="lois" className="space-y-4">
            <LOIManager lois={lois} properties={properties} isLoading={loisLoading} />
          </TabsContent>
        </Tabs>
      </div>
    </Layout>
  );
}

// Contract Creator Component
function ContractCreator({ templates, properties, initialPropertyId, selectedTemplateId, onTemplateChange }: {
  templates: any[];
  properties: any[];
  initialPropertyId?: number;
  selectedTemplateId: string;
  onTemplateChange: (id: string) => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const appliedInitial = useRef(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [formData, setFormData] = useState({
    title: "",
    propertyId: "",
    buyerName: "",
    sellerName: "",
    amount: "",
    purchasePrice: "",
    earnestMoney: "",
    closingDate: "",
    inspectionDeadline: "",
    assignmentFee: "",
    closingCosts: "",
    terms: "",
  });

  useEffect(() => {
    if (appliedInitial.current) return;
    if (!initialPropertyId) return;
    if (!properties.length) return;
    const match = properties.find((p: any) => p?.id === initialPropertyId);
    setFormData((prev) => {
      const next: any = { ...prev };
      if (!next.propertyId) next.propertyId = String(initialPropertyId);
      if (!next.title && match?.address) next.title = `Purchase Agreement - ${match.address}`;
      if (!next.amount && typeof match?.price !== "undefined" && match?.price !== null && String(match.price).trim() !== "") {
        next.amount = String(match.price);
      }
      return next;
    });
    appliedInitial.current = true;
  }, [initialPropertyId, properties]);

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch('/api/contract-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.message || 'Failed to create contract');
      }
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Contract created successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      setFormData({ title: "", propertyId: "", buyerName: "", sellerName: "", amount: "", purchasePrice: "", earnestMoney: "", closingDate: "", inspectionDeadline: "", assignmentFee: "", closingCosts: "", terms: "" });
    },
    onError: (e: any) => {
      toast({ title: "Failed to create contract", description: e?.message, variant: "destructive" });
    },
  });

  const template = templates.find(t => t.id.toString() === selectedTemplateId);

  // Gap 6: preview via shared contractPreviewText (same strict merge as the
  // server). Missing values are listed cleanly — never [BRACKET] placeholders
  // or raw HTML in the preview.
  const buildPreview = (): { text: string; missing: string[] } => {
    const base = template?.content || formData.terms;
    if (!base) return { text: "No template selected and no terms entered yet.", missing: [] };
    const selectedProperty = properties.find((p: any) => String(p.id) === String(formData.propertyId));
    const fmt = (v: string) => (v && !isNaN(Number(v)) ? "$" + Number(v).toLocaleString() : "");
    const mergeData: any = {
      ...formData,
      amount: fmt(formData.amount),
      purchasePrice: fmt(formData.purchasePrice || formData.amount),
      earnestMoney: fmt(formData.earnestMoney),
      assignmentFee: fmt(formData.assignmentFee),
      propertyAddress: selectedProperty?.address || "",
      contract: {
        purchasePrice: fmt(formData.purchasePrice || formData.amount),
        earnestMoney: fmt(formData.earnestMoney),
        closingDate: formData.closingDate,
        inspectionDeadline: formData.inspectionDeadline,
        assignmentFee: fmt(formData.assignmentFee),
      },
      offer: {
        amount: fmt(formData.amount),
        earnestMoney: fmt(formData.earnestMoney),
        closingDate: formData.closingDate,
      },
      property: { address: selectedProperty?.address || "" },
      seller: { name: formData.sellerName },
      buyer: { name: formData.buyerName },
      date: { today: new Date().toISOString().split("T")[0] },
    };
    return { text: contractPreviewText(String(base), mergeData), missing: unresolvedMergeFields(String(base), mergeData) };
  };
  const preview = buildPreview();
  const getPreviewContent = () => preview.text;

  const handleExport = async () => {
    if (preview.missing.length) {
      toast({
        title: "Missing contract fields",
        description: `Fill in before exporting: ${preview.missing.join(", ")}`,
        variant: "destructive",
      });
      setPreviewOpen(true);
      return;
    }
    setExporting(true);
    try {
      const body = {
        templateId: selectedTemplateId ? parseInt(selectedTemplateId) : null,
        propertyId: formData.propertyId ? parseInt(formData.propertyId) : null,
        title: formData.title,
        content: template?.content || formData.terms,
        mergeData: JSON.stringify(formData),
        status: 'draft',
      };
      const response = await fetch('/api/contract-documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err?.fields?.length
          ? `Missing contract fields: ${err.fields.join(", ")}`
          : err?.message || 'Failed to create contract');
      }
      const created = await response.json();
      const id = created?.id ?? created?.contract?.id;
      toast({ title: "Draft saved", description: "Opening PDF export…" });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      if (id) window.open(`/api/contract-documents/${id}/pdf`, "_blank");
    } catch (e: any) {
      toast({ title: e?.message || "Export failed", variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const template = templates.find(t => t.id.toString() === selectedTemplateId);
    createMutation.mutate({
      templateId: selectedTemplateId ? parseInt(selectedTemplateId) : null,
      propertyId: formData.propertyId ? parseInt(formData.propertyId) : null,
      title: formData.title,
      content: template?.content || formData.terms,
      mergeData: JSON.stringify(formData),
      status: 'draft',
    });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create New Contract</CardTitle>
        <CardDescription>Generate a contract from a template or create a custom one</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="template">Template (Optional)</Label>
              <Select value={selectedTemplateId} onValueChange={onTemplateChange}>
                <SelectTrigger data-testid="select-template">
                  <SelectValue placeholder="Select a template" />
                </SelectTrigger>
                <SelectContent>
                  {templates.filter((t: any) => isTemplateUsable(t.status)).map((template: any) => (
                    <SelectItem key={template.id} value={template.id.toString()}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="title">Contract Title</Label>
              <Input
                id="title"
                data-testid="input-title"
                value={formData.title}
                onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                placeholder="Purchase Agreement - 123 Main St"
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="property">Property</Label>
              <Select value={formData.propertyId} onValueChange={(value) => setFormData({ ...formData, propertyId: value })}>
                <SelectTrigger data-testid="select-property">
                  <SelectValue placeholder="Select property" />
                </SelectTrigger>
                <SelectContent>
                  {properties.map((property: any) => (
                    <SelectItem key={property.id} value={property.id.toString()}>
                      {property.address}, {property.city}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="buyer">Buyer Name</Label>
              <Input
                id="buyer"
                data-testid="input-buyer"
                value={formData.buyerName}
                onChange={(e) => setFormData({ ...formData, buyerName: e.target.value })}
                placeholder="John Doe"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="seller">Seller Name</Label>
              <Input
                id="seller"
                data-testid="input-seller"
                value={formData.sellerName}
                onChange={(e) => setFormData({ ...formData, sellerName: e.target.value })}
                placeholder="Jane Smith"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="amount">Contract Amount</Label>
              <Input
                id="amount"
                data-testid="input-amount"
                type="number"
                value={formData.amount}
                onChange={(e) => setFormData({ ...formData, amount: e.target.value })}
                placeholder="150000"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="purchasePrice">Purchase Price</Label>
              <Input
                id="purchasePrice"
                data-testid="input-purchase-price"
                type="number"
                value={formData.purchasePrice}
                onChange={(e) => setFormData({ ...formData, purchasePrice: e.target.value })}
                placeholder="150000"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="earnestMoney">Earnest Money ($)</Label>
              <Input
                id="earnestMoney"
                data-testid="input-earnest-money"
                type="number"
                value={formData.earnestMoney}
                onChange={(e) => setFormData({ ...formData, earnestMoney: e.target.value })}
                placeholder="5000"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="closingDate">Closing Date</Label>
              <Input
                id="closingDate"
                data-testid="input-closing-date"
                type="date"
                value={formData.closingDate}
                onChange={(e) => setFormData({ ...formData, closingDate: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="inspectionDeadline">Inspection Deadline</Label>
              <Input
                id="inspectionDeadline"
                data-testid="input-inspection-deadline"
                type="date"
                value={formData.inspectionDeadline}
                onChange={(e) => setFormData({ ...formData, inspectionDeadline: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="assignmentFee">Assignment Fee ($)</Label>
              <Input
                id="assignmentFee"
                data-testid="input-assignment-fee"
                type="number"
                value={formData.assignmentFee}
                onChange={(e) => setFormData({ ...formData, assignmentFee: e.target.value })}
                placeholder="15000"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="closingCosts">Estimated Closing Costs ($)</Label>
              <Input
                id="closingCosts"
                data-testid="input-closing-costs"
                type="number"
                value={formData.closingCosts}
                onChange={(e) => setFormData({ ...formData, closingCosts: e.target.value })}
                placeholder="2500"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="terms">Contract Terms & Content</Label>
            <Textarea
              id="terms"
              data-testid="textarea-terms"
              value={formData.terms}
              onChange={(e) => setFormData({ ...formData, terms: e.target.value })}
              placeholder="Enter contract terms and conditions..."
              className="min-h-[200px] font-mono text-sm"
            />
          </div>

          <div className="flex gap-3">
            <Button type="submit" data-testid="button-save-draft" disabled={createMutation.isPending}>
              <Save className="w-4 h-4 mr-2" />
              {createMutation.isPending ? "Saving..." : "Save as Draft"}
            </Button>
            <Button type="button" variant="outline" data-testid="button-preview" onClick={() => setPreviewOpen(true)}>
              <Eye className="w-4 h-4 mr-2" />
              Preview
            </Button>
            <Button type="button" variant="outline" data-testid="button-export-pdf" onClick={handleExport} disabled={exporting}>
              <Download className="w-4 h-4 mr-2" />
              {exporting ? "Saving…" : "Export as PDF"}
            </Button>
          </div>
        </form>

        <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
          <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col">
            <DialogHeader>
              <DialogTitle>Contract Preview</DialogTitle>
              {preview.missing.length > 0 && (
                <DialogDescription className="text-amber-700 dark:text-amber-400">
                  Missing fields (shown blank below, never invented): {preview.missing.join(", ")}.
                  Fill them in before exporting or sending.
                </DialogDescription>
              )}
            </DialogHeader>
            <div className="flex-1 overflow-auto border border-border rounded-md bg-muted/30 p-4">
              {/* US-Letter paginated preview (user-requested): same layout as the
                  printed letter — 8.5×11 pages, 1" margins, 12pt serif. */}
              <PaginatedLetterView content={getPreviewContent()} />
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setPreviewOpen(false)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

// Templates Manager Component
function TemplatesManager({ templates, isLoading, onUseTemplate }: { templates: any[], isLoading: boolean, onUseTemplate?: (id: string) => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [savePending, setSavePending] = useState(false);

  const saveEdit = async () => {
    if (!editing?.id) return;
    setSavePending(true);
    try {
      const payload = {
        name: editing.name,
        description: editing.description,
        category: editing.category,
        content: editing.content,
        mergeFields: Array.isArray(editing.mergeFields) ? editing.mergeFields : (editing.mergeFields || "").toString().split(',').map((s: string) => s.trim()).filter(Boolean),
      };
      const isApproved = editing.status === "approved";
      const url = isApproved ? `/api/contract-templates/${editing.id}/revise` : `/api/contract-templates/${editing.id}`;
      const method = isApproved ? "POST" : "PATCH";
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isApproved ? {} : payload),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as any).message || "Failed to save");
      toast({
        title: isApproved ? "New version created" : "Template updated",
        description: isApproved ? "Approved templates are immutable, so a draft revision was created." : undefined,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/contract-templates"] });
      setEditing(null);
    } catch (e: any) {
      toast({ title: e?.message || "Save failed", variant: "destructive" });
    } finally {
      setSavePending(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>Contract Templates</CardTitle>
            <CardDescription>Manage reusable contract templates</CardDescription>
          </div>
          <Button onClick={() => setShowCreate(!showCreate)} data-testid="button-new-template">
            <Plus className="w-4 h-4 mr-2" />
            New Template
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {showCreate && <TemplateCreator onClose={() => setShowCreate(false)} />}
        
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading templates...</div>
        ) : templates.length === 0 ? (
          <div className="text-center py-12">
            <FileSignature className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground mb-4">No templates yet</p>
            <Button onClick={() => setShowCreate(true)} data-testid="button-create-first-template">
              <Plus className="w-4 h-4 mr-2" />
              Create Your First Template
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
            {templates.map((template: any) => (
              <div
                key={template.id}
                className="p-4 border border-border rounded-lg hover:border-primary/50 transition-colors"
                data-testid={`template-${template.id}`}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <h3 className="font-semibold text-foreground">{template.name}</h3>
                  {template.status === "approved" ? (
                    <Badge className="bg-green-500/15 text-green-400 border-green-500/30 shrink-0" variant="outline">Approved</Badge>
                  ) : template.status === "archived" ? (
                    <Badge className="bg-gray-500/15 text-gray-400 border-gray-500/30 shrink-0" variant="outline">Archived</Badge>
                  ) : (
                    <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/30 shrink-0" variant="outline">Draft</Badge>
                  )}
                </div>
                <p className="text-sm text-muted-foreground mb-3">{template.description}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground mb-3">
                  <span className="capitalize">{template.category}</span>
                  <span>v{template.version ?? 1}</span>
                  {template.jurisdiction ? <span>{template.jurisdiction}</span> : null}
                  {template.ownerUserId ? <span>Owner #{template.ownerUserId}</span> : null}
                  {template.lastReviewedAt ? <span>Reviewed {String(template.lastReviewedAt).slice(0, 10)}</span> : null}
                </div>
                {template.status !== "approved" ? (
                  <p className="text-xs text-amber-400/90 bg-amber-500/5 border border-amber-500/20 rounded-md px-2 py-1.5 mb-3">
                    Not attorney-approved — have a real-estate attorney review this template for your jurisdiction before use.
                  </p>
                ) : null}
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground capitalize">{template.status}</span>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      title="Download as professional PDF"
                      onClick={async () => {
                        try {
                          const res = await fetch(`/api/contract-templates/${template.id}/pdf`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({}),
                          });
                          if (!res.ok) throw new Error("PDF generation failed");
                          const blob = await res.blob();
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement("a");
                          a.href = url;
                          a.download = `${template.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.pdf`;
                          a.click();
                          URL.revokeObjectURL(url);
                        } catch (e: any) {
                          toast({ title: e?.message || "PDF download failed", variant: "destructive" });
                        }
                      }}
                    >
                      PDF
                    </Button>
                    <Button variant="outline" size="sm" data-testid={`button-edit-${template.id}`} onClick={() => setEditing({ ...template, mergeFields: Array.isArray(template.mergeFields) ? template.mergeFields.join(", ") : (template.mergeFields || "") })}>
                      Edit
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      data-testid={`button-use-${template.id}`}
                      onClick={() => onUseTemplate && onUseTemplate(String(template.id))}
                      disabled={!isTemplateUsable(template.status)}
                      title={isTemplateUsable(template.status) ? undefined : "Archived templates can't be used to generate contracts"}
                    >
                      Use
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(open) => { if (!open) setEditing(null); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Edit Template{editing?.status === "approved" ? " (creates new version)" : ""}</DialogTitle>

          </DialogHeader>
          <div className="flex-1 overflow-auto space-y-4">
            {editing ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Name</Label>
                    <Input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} disabled={editing.status === "approved"} />
                  </div>
                  <div className="space-y-2">
                    <Label>Category</Label>
                    <Input value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value })} disabled={editing.status === "approved"} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Description</Label>
                  <Input value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} disabled={editing.status === "approved"} />
                </div>
                <div className="space-y-2">
                  <Label>Content</Label>
                  <Textarea value={editing.content} onChange={(e) => setEditing({ ...editing, content: e.target.value })} disabled={editing.status === "approved"} className="min-h-[200px] font-mono text-sm" />
                </div>
              </>
            ) : null}
          </div>
          <DialogFooter>
            {editing?.status === "approved" ? (
              <p className="text-xs text-muted-foreground mr-auto">Approved templates are locked. Saving creates a new draft version you can then approve.</p>
            ) : null}
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={savePending}>{savePending ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// Template Creator Component
function TemplateCreator({ onClose }: { onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    name: "",
    description: "",
    category: "purchase",
    content: "",
    mergeFields: "",
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch('/api/contract-templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to create template');
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Template created successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-templates'] });
      onClose();
    },
    onError: () => {
      toast({ title: "Failed to create template", variant: "destructive" });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      ...formData,
      mergeFields: formData.mergeFields ? formData.mergeFields.split(',').map(f => f.trim()) : [],
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-4 bg-accent/5 rounded-lg mb-4">
      <h3 className="font-semibold text-lg">Create New Template</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="template-name">Template Name</Label>
          <Input
            id="template-name"
            data-testid="input-template-name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder="e.g., Standard Purchase Agreement"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="template-category">Category</Label>
          <Select value={formData.category} onValueChange={(value) => setFormData({ ...formData, category: value })}>
            <SelectTrigger data-testid="select-template-category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="purchase">Purchase Agreement</SelectItem>
              <SelectItem value="assignment">Assignment Contract</SelectItem>
              <SelectItem value="option">Option Contract</SelectItem>
              <SelectItem value="loi">Letter of Intent</SelectItem>
              <SelectItem value="other">Other</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="template-description">Description</Label>
        <Input
          id="template-description"
          data-testid="input-template-description"
          value={formData.description}
          onChange={(e) => setFormData({ ...formData, description: e.target.value })}
          placeholder="Brief description of this template"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="template-content">Template Content</Label>
        <Textarea
          id="template-content"
          data-testid="textarea-template-content"
          value={formData.content}
          onChange={(e) => setFormData({ ...formData, content: e.target.value })}
          placeholder="Enter template content with merge fields like {{buyerName}}, {{sellerName}}, etc."
          className="min-h-[200px] font-mono text-sm"
          required
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="template-merge-fields">Merge Fields (comma-separated)</Label>
        <Input
          id="template-merge-fields"
          data-testid="input-template-merge-fields"
          value={formData.mergeFields}
          onChange={(e) => setFormData({ ...formData, mergeFields: e.target.value })}
          placeholder="e.g., buyerName, sellerName, propertyAddress, purchasePrice"
        />
      </div>
      <div className="flex gap-3">
        <Button type="submit" data-testid="button-save-template" disabled={createMutation.isPending}>
          <Save className="w-4 h-4 mr-2" />
          {createMutation.isPending ? "Saving..." : "Save Template"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} data-testid="button-cancel-template">
          Cancel
        </Button>
      </div>
    </form>
  );
}

// LOI Manager Component
function LOIManager({ lois, properties, isLoading }: { lois: any[], properties: any[], isLoading: boolean }) {
  const [showCreate, setShowCreate] = useState(false);
  const [viewLoi, setViewLoi] = useState<any>(null);

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>Letters of Intent</CardTitle>
            <CardDescription>Create and track LOIs for property acquisitions</CardDescription>
          </div>
          <Button onClick={() => setShowCreate(!showCreate)} data-testid="button-new-loi">
            <Plus className="w-4 h-4 mr-2" />
            New LOI
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {showCreate && <LOICreator properties={properties} onClose={() => setShowCreate(false)} />}
        
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading LOIs...</div>
        ) : lois.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground">No LOIs yet</p>
          </div>
        ) : (
          <div className="space-y-3 mt-4">
            {lois.map((loi: any) => (
              <div
                key={loi.id}
                className="flex items-center justify-between p-4 border border-border rounded-lg"
                data-testid={`loi-${loi.id}`}
              >
                <div className="flex-1">
                  <h3 className="font-semibold text-foreground">{loi.buyerName} → {loi.sellerName}</h3>
                  <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                    <span>Offer: ${parseFloat(loi.offerAmount).toLocaleString()}</span>
                    <span className="capitalize">Status: {loi.status}</span>
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" data-testid={`button-view-loi-${loi.id}`} onClick={() => setViewLoi(loi)}>
                    View
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <Dialog open={!!viewLoi} onOpenChange={(open) => { if (!open) setViewLoi(null); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Letter of Intent</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto space-y-3 text-sm">
            {viewLoi ? (
              <>
                <Row label="Buyer" value={viewLoi.buyerName} />
                <Row label="Seller" value={viewLoi.sellerName} />
                <Row label="Offer Amount" value={viewLoi.offerAmount ? "$" + Number(viewLoi.offerAmount).toLocaleString() : "—"} />
                <Row label="Earnest Money" value={viewLoi.earnestMoney ? "$" + Number(viewLoi.earnestMoney).toLocaleString() : "—"} />
                <Row label="Closing Date" value={viewLoi.closingDate || "—"} />
                <Row label="Status" value={viewLoi.status ? String(viewLoi.status).toUpperCase() : "—"} />
                <Row label="Special Terms" value={viewLoi.specialTerms || "—"} />
              </>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setViewLoi(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// LOI Creator Component
function LOICreator({ properties, onClose }: { properties: any[], onClose: () => void }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formData, setFormData] = useState({
    propertyId: "",
    buyerName: "",
    sellerName: "",
    offerAmount: "",
    earnestMoney: "",
    closingDate: "",
    specialTerms: "",
  });

  const createMutation = useMutation({
    mutationFn: async (data: any) => {
      const response = await fetch('/api/lois', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to create LOI');
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "LOI created successfully" });
      queryClient.invalidateQueries({ queryKey: ['/api/lois'] });
      onClose();
    },
    onError: () => {
      toast({ title: "Failed to create LOI", variant: "destructive" });
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createMutation.mutate({
      ...formData,
      propertyId: parseInt(formData.propertyId),
      offerAmount: formData.offerAmount,
      earnestMoney: formData.earnestMoney || null,
      closingDate: formData.closingDate || null,
      status: 'draft',
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-4 bg-accent/5 rounded-lg mb-4">
      <h3 className="font-semibold text-lg">Create New LOI</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="loi-property">Property</Label>
          <Select value={formData.propertyId} onValueChange={(value) => setFormData({ ...formData, propertyId: value })} required>
            <SelectTrigger data-testid="select-loi-property">
              <SelectValue placeholder="Select property" />
            </SelectTrigger>
            <SelectContent>
              {properties.map((property: any) => (
                <SelectItem key={property.id} value={property.id.toString()}>
                  {property.address}, {property.city}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <Label htmlFor="loi-buyer">Buyer Name</Label>
          <Input
            id="loi-buyer"
            data-testid="input-loi-buyer"
            value={formData.buyerName}
            onChange={(e) => setFormData({ ...formData, buyerName: e.target.value })}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="loi-seller">Seller Name</Label>
          <Input
            id="loi-seller"
            data-testid="input-loi-seller"
            value={formData.sellerName}
            onChange={(e) => setFormData({ ...formData, sellerName: e.target.value })}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="loi-offer">Offer Amount</Label>
          <Input
            id="loi-offer"
            data-testid="input-loi-offer"
            type="number"
            value={formData.offerAmount}
            onChange={(e) => setFormData({ ...formData, offerAmount: e.target.value })}
            required
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="loi-earnest">Earnest Money</Label>
          <Input
            id="loi-earnest"
            data-testid="input-loi-earnest"
            type="number"
            value={formData.earnestMoney}
            onChange={(e) => setFormData({ ...formData, earnestMoney: e.target.value })}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="loi-closing">Closing Date</Label>
          <Input
            id="loi-closing"
            data-testid="input-loi-closing"
            type="date"
            value={formData.closingDate}
            onChange={(e) => setFormData({ ...formData, closingDate: e.target.value })}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="loi-terms">Special Terms</Label>
        <Textarea
          id="loi-terms"
          data-testid="textarea-loi-terms"
          value={formData.specialTerms}
          onChange={(e) => setFormData({ ...formData, specialTerms: e.target.value })}
          placeholder="Enter any special terms or conditions..."
          className="min-h-[100px]"
        />
      </div>

      <div className="flex gap-3">
        <Button type="submit" data-testid="button-create-loi" disabled={createMutation.isPending}>
          {createMutation.isPending ? "Creating..." : "Create LOI"}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} data-testid="button-cancel-loi">
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ContractsList({
  contracts,
  isLoading,
  onCreateNew,
  statusInFilter,
  onClearFilter,
}: {
  contracts: any[];
  isLoading: boolean;
  onCreateNew: () => void;
  statusInFilter?: string[];
  onClearFilter?: () => void;
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [sendOpen, setSendOpen] = useState(false);
  const [sendContract, setSendContract] = useState<any>(null);
  const [signerName, setSignerName] = useState("");
  const [signerEmail, setSignerEmail] = useState("");
  const [signerUrl, setSignerUrl] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [ccEmails, setCcEmails] = useState("");
  const [bulkRecipients, setBulkRecipients] = useState("");
  const [viewOpen, setViewOpen] = useState(false);
  const [viewContract, setViewContract] = useState<any>(null);
  const [viewContent, setViewContent] = useState("");
  const [viewLoading, setViewLoading] = useState(false);
  const [deleteContract, setDeleteContract] = useState<any>(null);

  const openView = async (contract: any) => {
    setViewContract(contract);
    setViewContent("");
    setViewOpen(true);
    setViewLoading(true);
    try {
      const res = await fetch(`/api/contract-documents/${contract.id}/view`);
      const json = await res.json().catch(() => ({}));
      setViewContent(String((json as any)?.content ?? ""));
    } catch {
      setViewContent("");
    } finally {
      setViewLoading(false);
    }
  };

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: number, status: string }) => {
      const response = await fetch(`/api/contract-documents/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error('Failed to update status');
      return response.json();
    },
    onSuccess: (_res: any, vars: { id: number; status: string }) => {
      toast({ title: "Contract status updated" });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      // Disposition audit fix: contract pipeline drives the opportunity pipeline.
      const doc = contracts.find((c: any) => c.id === vars.id);
      if (doc?.propertyId) {
        const nextStage = vars.status === 'sent' ? 'under_contract' : vars.status === 'executed' ? 'in_disposition' : null;
        if (nextStage) {
          fetch(`/api/opportunities/${doc.propertyId}/stage-change`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include',
            body: JSON.stringify({ stage: nextStage, notes: `Auto-advanced: contract ${vars.status === 'sent' ? 'sent for signature' : 'executed'} (${doc.title})` }),
          }).then((r) => {
            if (r.ok) {
              queryClient.invalidateQueries({ queryKey: ['/api/opportunities'] });
              queryClient.invalidateQueries({ queryKey: ['/api/opportunities', doc.propertyId] });
            }
          }).catch(() => {});
        }
      }
    },
  });

  const deleteContractMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await fetch(`/api/contract-documents/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Failed to delete contract');
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Contract deleted" });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      setDeleteContract(null);
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to delete contract", variant: "destructive" }),
  });

  const sendEnvelopeMutation = useMutation({
    mutationFn: async () => {
      if (!sendContract?.id) throw new Error("Missing contract");
      const response = await fetch(`/api/contract-documents/${sendContract.id}/envelopes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          signerName, signerEmail,
          accessCode: accessCode.trim() || undefined,
          ccEmails: ccEmails.split(",").map((e) => e.trim()).filter(Boolean),
        }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error((json as any).message || "Failed to send");
      return json;
    },
    onSuccess: (data: any) => {
      setSignerUrl(String(data?.signerUrl || ""));
      const emailError = typeof data?.emailError === "string" ? String(data.emailError) : "";
      if (emailError) {
        toast({ title: "Link created", description: `Email failed: ${emailError}`, variant: "destructive" });
      } else {
        toast({ title: "Sent for signature" });
      }
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      // Disposition audit fix: sending for signature puts the deal under contract.
      if (sendContract?.propertyId) {
        fetch(`/api/opportunities/${sendContract.propertyId}/stage-change`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ stage: 'under_contract', notes: `Auto-advanced: contract sent for signature (${sendContract.title})` }),
        }).then((r) => {
          if (r.ok) {
            queryClient.invalidateQueries({ queryKey: ['/api/opportunities'] });
            queryClient.invalidateQueries({ queryKey: ['/api/opportunities', sendContract.propertyId] });
          }
        }).catch(() => {});
      }
    },
    onError: (e: any) => toast({ title: e?.message || "Failed to send", variant: "destructive" }),
  });

  const getNextStatus = (current: string): string | null => {
    const flow: Record<string, string> = {
      draft: 'sent',
      sent: 'executed',
      executed: 'closed',
    };
    return flow[current] || null;
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'draft': return <Clock className="w-4 h-4" />;
      case 'sent': return <Send className="w-4 h-4" />;
      case 'executed': return <FileSignature className="w-4 h-4" />;
      case 'closed': return <CheckCircle className="w-4 h-4" />;
      default: return <FileText className="w-4 h-4" />;
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex justify-between items-center">
          <div>
            <CardTitle>Active Contracts</CardTitle>
            <CardDescription>View and manage all contract documents</CardDescription>
            {statusInFilter?.length ? (
              <div className="mt-2 flex items-center gap-2 text-xs">
                <Badge variant="outline">Filtered: {statusInFilter.join(", ")}</Badge>
                {onClearFilter ? (
                  <button type="button" className="text-primary hover:underline" onClick={onClearFilter}>
                    Clear
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Pipeline:</span>
              <Badge variant="outline" className="bg-gray-500/10">Draft</Badge>
              <ArrowRight className="w-3 h-3 text-muted-foreground" />
              <Badge variant="outline" className="bg-blue-500/10">Sent</Badge>
              <ArrowRight className="w-3 h-3 text-muted-foreground" />
              <Badge variant="outline" className="bg-green-500/10">Executed</Badge>
              <ArrowRight className="w-3 h-3 text-muted-foreground" />
              <Badge variant="outline" className="bg-purple-500/10">Closed</Badge>
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="text-center py-8 text-muted-foreground">Loading contracts...</div>
        ) : contracts.length === 0 ? (
          <div className="text-center py-12">
            <FileText className="w-12 h-12 mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-muted-foreground mb-4">No contracts yet</p>
            <Button onClick={onCreateNew} data-testid="button-create-first">
              <Plus className="w-4 h-4 mr-2" />
              Create Your First Contract
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {contracts.map((contract: any) => {
              const nextStatus = getNextStatus(contract.status);
              return (
                <div
                  key={contract.id}
                  className="flex items-center justify-between p-4 border border-border rounded-lg hover:bg-accent/5 transition-colors"
                  data-testid={`contract-${contract.id}`}
                >
                  <div className="flex items-center gap-4 flex-1">
                    <div className={`p-2 rounded-full ${statusColors[contract.status] || 'bg-gray-500'}`}>
                      {getStatusIcon(contract.status)}
                    </div>
                    <div>
                      <h3 className="font-semibold text-foreground">{contract.title}</h3>
                      <div className="flex items-center gap-4 mt-1 text-sm text-muted-foreground">
                        <span>Type: {contract.documentType || 'contract'}</span>
                        <Badge variant="outline" className={`${statusColors[contract.status]}/10 capitalize`}>
                          {contract.status}
                        </Badge>
                        <span>Version: {contract.version || 1}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSendContract(contract);
                        setSignerName("");
                        setSignerEmail("");
                        setSignerUrl("");
                        setSendOpen(true);
                      }}
                    >
                      <Send className="w-4 h-4 mr-2" />
                      E-Sign
                    </Button>
                    {nextStatus && (
                      <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={() => updateStatusMutation.mutate({ id: contract.id, status: nextStatus })}
                        disabled={updateStatusMutation.isPending}
                        data-testid={`button-advance-${contract.id}`}
                      >
                        <ChevronRight className="w-4 h-4 mr-1" />
                        Mark as {nextStatus.charAt(0).toUpperCase() + nextStatus.slice(1)}
                      </Button>
                    )}
                    <Button variant="outline" size="sm" data-testid={`button-view-${contract.id}`} onClick={() => openView(contract)}>
                      <Eye className="w-4 h-4 mr-2" />
                      View
                    </Button>
                    {contract.status === 'draft' && (
                      <Button variant="outline" size="sm" className="text-red-600 hover:text-red-700" data-testid={`button-delete-${contract.id}`} onClick={() => setDeleteContract(contract)}>
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    )}                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send for Signature</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="text-sm text-muted-foreground">{sendContract?.title || ""}</div>
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <strong>How sending works:</strong> the signer is emailed a secure signing
              link (the result tells you if email delivery failed — then copy the link
              and deliver it yourself). Reminders go out automatically; the completed
              signed PDF with its Certificate of Completion is emailed to all parties.
            </div>
            <div className="grid gap-2">
              <Label>Signer name</Label>
              <Input value={signerName} onChange={(e) => setSignerName(e.target.value)} placeholder="Seller name" />
            </div>
            <div className="grid gap-2">
              <Label>Signer email</Label>
              <Input value={signerEmail} onChange={(e) => setSignerEmail(e.target.value)} placeholder="seller@email.com" />
            </div>
            <div className="grid gap-2">
              <Label>Access code (optional)</Label>
              <Input value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="Share separately — never emailed" />
            </div>
            <div className="grid gap-2">
              <Label>CC emails (optional, comma-separated)</Label>
              <Input value={ccEmails} onChange={(e) => setCcEmails(e.target.value)} placeholder="title@example.com" />
            </div>
            <div className="grid gap-2">
              <Label>Bulk send instead (one per line: Name, email)</Label>
              <textarea
                className="border rounded-md p-2 text-sm min-h-[72px] bg-background"
                value={bulkRecipients} onChange={(e) => setBulkRecipients(e.target.value)}
                placeholder={"Buyer One, one@example.com\nBuyer Two, two@example.com"}
                aria-label="Bulk recipients"
              />
              <Button
                variant="secondary"
                disabled={!bulkRecipients.trim() || !sendContract?.id}
                onClick={async () => {
                  const recipients = bulkRecipients.split("\n").map((line) => {
                    const [name, email] = line.split(",").map((v) => (v || "").trim());
                    return { name, email };
                  }).filter((r) => r.name && r.email);
                  const res = await fetch("/api/esign/bulk-send", {
                    method: "POST", credentials: "include",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      contractDocumentId: sendContract.id, recipients,
                      accessCode: accessCode.trim() || undefined,
                      ccEmails: ccEmails.split(",").map((e) => e.trim()).filter(Boolean),
                    }),
                  });
                  const json = await res.json().catch(() => ({}));
                  if (!res.ok) {
                    toast({ title: (json as any).message || "Bulk send failed", variant: "destructive" });
                    return;
                  }
                  toast({ title: `Bulk send: ${json.sent}/${json.total} emailed` });
                  queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
                }}
              >
                Bulk send
              </Button>
            </div>
            {signerUrl ? (
              <div className="space-y-2">
                <Label>Signer link</Label>
                <Input value={signerUrl} readOnly />
                <Button
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(signerUrl);
                      toast({ title: "Copied link" });
                    } catch {
                      toast({ title: "Copy failed", variant: "destructive" });
                    }
                  }}
                >
                  Copy link
                </Button>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              onClick={() => sendEnvelopeMutation.mutate()}
              disabled={!signerName.trim() || !signerEmail.trim() || sendEnvelopeMutation.isPending}
            >
              Send
            </Button>
            <Button variant="outline" onClick={() => setSendOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-hidden flex flex-col">
          <DialogHeader>
            <DialogTitle>Contract: {viewContract?.title || ""}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 overflow-auto border border-border rounded-md bg-muted/30 p-4 font-mono text-sm whitespace-pre-wrap">
            {viewLoading ? "Loading…" : (viewContent || "This draft has no rendered content yet.")}
          </div>
          <DialogFooter className="justify-end">
            <Button
              variant="secondary"
              onClick={() => viewContract?.id && window.open(`/api/contract-documents/${viewContract.id}/pdf`, "_blank")}
            >
              <Download className="w-4 h-4 mr-2" />
              Download PDF
            </Button>
            <Button variant="outline" onClick={() => setViewOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!deleteContract} onOpenChange={(open) => { if (!open) setDeleteContract(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete contract?</DialogTitle>
            <DialogDescription>
              "{deleteContract?.title || ""}" will be permanently removed along with its envelopes and signature fields. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteContract(null)}>Cancel</Button>
            <Button variant="destructive" data-testid="button-confirm-delete-contract" onClick={() => deleteContract && deleteContractMutation.mutate(deleteContract.id)} disabled={deleteContractMutation.isPending}>
              {deleteContractMutation.isPending ? "Deleting…" : "Delete contract"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function ClosingModule({ contracts, properties }: { contracts: any[], properties: any[] }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [selectedContract, setSelectedContract] = useState<any>(null);
  const [closingData, setClosingData] = useState({
    assignmentFee: "",
    closingCosts: "",
    buyerPaid: false,
    titleReceived: false,
    fundsWired: false,
    docsRecorded: false,
    notes: "",
  });

  const executedContracts = contracts.filter(c => c.status === 'executed');

  const closeContractMutation = useMutation({
    mutationFn: async ({ contractId, data }: { contractId: number, data: any }) => {
      // Disposition audit fix #4: closing records a real ledger row
      // (deal_assignments), advances the opportunity, and logs activity.
      const response = await fetch(`/api/contract-documents/${contractId}/close`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ closingData: data.closingData }),
      });
      if (!response.ok) {
        const json = await response.json().catch(() => ({}));
        throw new Error((json as any).message || 'Failed to close contract');
      }
      return response.json();
    },
    // Item 3 (2026-09-16 audit): failures must be visible — this used to have
    // no onError, so a rejected close silently did nothing.
    onError: (e: any) => {
      toast({ title: e?.message || "Failed to close deal", variant: "destructive" });
    },
    onSuccess: () => {
      toast({ title: "Deal closed successfully!", description: "Revenue recorded on the deal ledger; opportunity moved to Sold." });
      queryClient.invalidateQueries({ queryKey: ['/api/contract-documents'] });
      queryClient.invalidateQueries({ queryKey: ['/api/deal-assignments'] });
      queryClient.invalidateQueries({ queryKey: ['/api/opportunities'] });
      setSelectedContract(null);
      setClosingData({
        assignmentFee: "",
        closingCosts: "",
        buyerPaid: false,
        titleReceived: false,
        fundsWired: false,
        docsRecorded: false,
        notes: "",
      });
    },
  });

  const handleCloseDeal = () => {
    if (!selectedContract) return;
    const allChecked = closingData.buyerPaid && closingData.titleReceived && closingData.fundsWired && closingData.docsRecorded;
    const feeNum = parseFloat(String(closingData.assignmentFee || ""));
    if (!Number.isFinite(feeNum) || feeNum < 0) {
      toast({ title: "Enter the assignment fee collected", variant: "destructive" });
      return;
    }
    if (!allChecked) {
      toast({ title: "Complete all checklist items to close the deal", description: "Tick every box in the Closing Checklist above, then save.", variant: "destructive" });
      return;
    }
    closeContractMutation.mutate({
      contractId: selectedContract.id,
      data: {
        mergeData: selectedContract.mergeData,
        closingData,
      },
    });
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-primary" />
            Deals Ready to Close
          </CardTitle>
          <CardDescription>Executed contracts awaiting final closing</CardDescription>
        </CardHeader>
        <CardContent>
          {executedContracts.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <FileSignature className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>No executed contracts ready to close</p>
              <p className="text-sm mt-1">Contracts appear here after being marked as "Executed"</p>
            </div>
          ) : (
            <div className="space-y-3">
              {executedContracts.map((contract: any) => (
                <div
                  key={contract.id}
                  onClick={() => {
                    // M47: prefill the checklist from the contract's own values
                    // instead of hardcoding 10000/500.
                    let md: any = {};
                    try {
                      md = contract.mergeData ? (typeof contract.mergeData === "string" ? JSON.parse(contract.mergeData) : contract.mergeData) : {};
                    } catch { md = {}; }
                    const fee = String(md?.closingData?.assignmentFee ?? md?.assignmentFee ?? "");
                    const costs = String(md?.closingData?.closingCosts ?? md?.closingCosts ?? "");
                    setSelectedContract(contract);
                    setClosingData({
                      assignmentFee: fee,
                      closingCosts: costs,
                      buyerPaid: false,
                      titleReceived: false,
                      fundsWired: false,
                      docsRecorded: false,
                      notes: "",
                    });
                  }}
                  className={`p-4 border rounded-lg cursor-pointer transition-colors ${
                    selectedContract?.id === contract.id 
                      ? 'border-primary bg-primary/5' 
                      : 'border-border hover:border-primary/50'
                  }`}
                  data-testid={`closing-contract-${contract.id}`}
                >
                  <h3 className="font-semibold">{contract.title}</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Ready for closing procedures
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <DollarSign className="w-5 h-5 text-green-500" />
            Closing Checklist
          </CardTitle>
          <CardDescription>
            {selectedContract 
              ? `Complete closing for: ${selectedContract.title}` 
              : 'Select a contract to begin closing process'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!selectedContract ? (
            <div className="text-center py-8 text-muted-foreground">
              <CheckCircle className="w-12 h-12 mx-auto mb-3 opacity-50" />
              <p>Select a contract from the left panel</p>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Assignment Fee</Label>
                  <Input
                    type="number"
                    placeholder="10000"
                    value={closingData.assignmentFee}
                    onChange={(e) => setClosingData({ ...closingData, assignmentFee: e.target.value })}
                    data-testid="input-assignment-fee"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Closing Costs</Label>
                  <Input
                    type="number"
                    placeholder="500"
                    value={closingData.closingCosts}
                    onChange={(e) => setClosingData({ ...closingData, closingCosts: e.target.value })}
                    data-testid="input-closing-costs"
                  />
                </div>
              </div>

              <div className="space-y-4 p-4 bg-accent/5 rounded-lg">
                <h4 className="font-semibold flex items-center gap-2">
                  <CheckCircle className="w-4 h-4" />
                  Closing Checklist
                </h4>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <Checkbox 
                      id="buyerPaid" 
                      checked={closingData.buyerPaid}
                      onCheckedChange={(checked) => setClosingData({ ...closingData, buyerPaid: !!checked })}
                      data-testid="checkbox-buyer-paid"
                    />
                    <label htmlFor="buyerPaid" className="text-sm cursor-pointer">
                      Buyer has submitted payment
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    <Checkbox 
                      id="titleReceived" 
                      checked={closingData.titleReceived}
                      onCheckedChange={(checked) => setClosingData({ ...closingData, titleReceived: !!checked })}
                      data-testid="checkbox-title-received"
                    />
                    <label htmlFor="titleReceived" className="text-sm cursor-pointer">
                      Title documents received
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    <Checkbox 
                      id="fundsWired" 
                      checked={closingData.fundsWired}
                      onCheckedChange={(checked) => setClosingData({ ...closingData, fundsWired: !!checked })}
                      data-testid="checkbox-funds-wired"
                    />
                    <label htmlFor="fundsWired" className="text-sm cursor-pointer">
                      Funds wired to escrow/title company
                    </label>
                  </div>
                  <div className="flex items-center gap-3">
                    <Checkbox 
                      id="docsRecorded" 
                      checked={closingData.docsRecorded}
                      onCheckedChange={(checked) => setClosingData({ ...closingData, docsRecorded: !!checked })}
                      data-testid="checkbox-docs-recorded"
                    />
                    <label htmlFor="docsRecorded" className="text-sm cursor-pointer">
                      Documents recorded with county
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Closing Notes</Label>
                <Textarea
                  placeholder="Any additional notes about this closing..."
                  value={closingData.notes}
                  onChange={(e) => setClosingData({ ...closingData, notes: e.target.value })}
                  data-testid="textarea-closing-notes"
                />
              </div>

              <Button 
                className="w-full" 
                onClick={handleCloseDeal}
                disabled={closeContractMutation.isPending}
                data-testid="button-close-deal"
              >
                <CheckCircle className="w-4 h-4 mr-2" />
                {closeContractMutation.isPending ? "Closing Deal..." : "Close Deal & Record Revenue"}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
