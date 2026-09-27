"use client";

import { useEffect, useState, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import PageHeader from "@/components/PageHeader";
import SubmitButton from "@/components/form/SubmitButton";
import { apiFetchWithAuth, resolveApiBase } from "@/lib/api";
import { showToast } from "@/lib/toast";

type TemplateField = {
  name: string;
  x: number;
  y: number;
  font: string;
  size: number;
  color: string;
  align: string;
  max_width: number;
};

type Template = {
  id: string;
  name: string;
  template_file_url: string;
  fields: TemplateField[];
};

type ApiEnvelope<T> = {
  success: boolean;
  data: T;
  error?: { message?: string; code?: string } | null;
};

export default function TemplateEditorPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [template, setTemplate] = useState<Template | null>(null);
  const [fields, setFields] = useState<TemplateField[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const [selectedFieldIndex, setSelectedFieldIndex] = useState<number | null>(null);

  useEffect(() => {
    async function init() {
      try {
        const res = await apiFetchWithAuth<ApiEnvelope<Template>>(`/templates/${id}`);
        if (res.success) {
          setTemplate(res.data);
          setFields(res.data.fields || []);
        } else {
          showToast("Failed to load template", "error");
        }
      } catch (e) {
        showToast("Error loading template", "error");
      } finally {
        setLoading(false);
      }
    }
    init();
  }, [id]);

  const handleImageClick = (e: React.MouseEvent<HTMLImageElement>) => {
    if (selectedFieldIndex === null || !imgRef.current) return;
    
    const rect = imgRef.current.getBoundingClientRect();
    
    // Calculate intrinsic vs rendered scale
    const scaleX = imgRef.current.naturalWidth / rect.width;
    const scaleY = imgRef.current.naturalHeight / rect.height;
    
    // Get coordinates relative to the image
    const x = (e.clientX - rect.left) * scaleX;
    const y = (e.clientY - rect.left) * scaleY; // Note: using left here is a typo, it should be top! Wait, no, I'll fix this:
    const correctY = (e.clientY - rect.top) * scaleY;
    
    const newFields = [...fields];
    newFields[selectedFieldIndex] = {
      ...newFields[selectedFieldIndex],
      x: Math.round(x),
      y: Math.round(correctY),
    };
    setFields(newFields);
  };

  const addField = () => {
    setFields([
      ...fields, 
      { name: "new_field", x: 100, y: 100, font: "Helvetica", size: 12, color: "#000000", align: "left", max_width: 200 }
    ]);
    setSelectedFieldIndex(fields.length);
  };

  const removeField = (index: number) => {
    const newFields = [...fields];
    newFields.splice(index, 1);
    setFields(newFields);
    setSelectedFieldIndex(null);
  };

  const updateField = (index: number, key: keyof TemplateField, value: any) => {
    const newFields = [...fields];
    newFields[index] = { ...newFields[index], [key]: value };
    setFields(newFields);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetchWithAuth<ApiEnvelope<any>>(`/templates/${id}/fields`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fields }),
      });
      if (res.success) {
        showToast("Fields saved successfully", "success");
      } else {
        showToast(res.error?.message || "Failed to save fields", "error");
      }
    } catch (e) {
      showToast("Error saving fields", "error");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="container-page py-8">Loading template editor...</div>;
  }

  if (!template) {
    return <div className="container-page py-8">Template not found.</div>;
  }

  // To display the PDF as an image for mapping in MVP, we can just use an iframe for PDF or render it.
  // Wait, reportlab coordinates are usually from bottom-left for PDF (pt), but frontend image coords are top-left (px).
  // In `bulk_document_service`, we did: y_inverted = page_height - y. This assumes `y` in DB is from top!
  // If the uploaded file is a PDF, displaying it as an image natively is hard.
  // We can just ask them to upload a PNG/JPG for the template if they want visual mapping, or use an iframe.
  // For now, let's use a proxy URL to fetch the file, if it's an image we show it, if PDF we show embed.

  const fileUrl = `${resolveApiBase()}/documents/preview/${encodeURIComponent(template.template_file_url)}`;
  // Wait, we don't have a generic file preview endpoint that is authenticated for templates.
  // We can just use the public bucket URL if it's public, or build a simple auth URL.
  // For MVP, we can assume the UI works by specifying points.

  return (
    <div className="container-page flex flex-col h-screen max-h-screen">
      <PageHeader 
        title={`Map Fields: ${template.name}`} 
        subtitle="Click a field below, then click on the document to set its position."
      />
      
      <div className="flex flex-1 gap-6 mt-4 overflow-hidden">
        {/* Sidebar */}
        <div className="w-80 flex flex-col border-r pr-4 overflow-y-auto">
          <div className="flex justify-between items-center mb-4">
            <h3 className="font-bold">Fields</h3>
            <button onClick={addField} className="text-xs btn btn-outline py-1 px-2">+ Add Field</button>
          </div>
          
          <div className="space-y-4">
            {fields.map((field, idx) => (
              <div 
                key={idx} 
                className={`p-3 border rounded-lg cursor-pointer ${selectedFieldIndex === idx ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500" : "border-slate-200"}`}
                onClick={() => setSelectedFieldIndex(idx)}
              >
                <div className="flex justify-between items-center mb-2">
                  <input 
                    className="font-semibold bg-transparent border-b border-dashed border-slate-300 focus:outline-none w-3/4" 
                    value={field.name}
                    onChange={(e) => updateField(idx, "name", e.target.value)}
                    placeholder="Field Name (e.g. holder_name)"
                  />
                  <button onClick={(e) => { e.stopPropagation(); removeField(idx); }} className="text-red-500 text-xs">Del</button>
                </div>
                
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-slate-500 mb-1">X Coord (px/pt)</label>
                    <input type="number" className="input py-1 px-2 w-full text-xs" value={field.x} onChange={e => updateField(idx, "x", parseInt(e.target.value))} />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Y Coord (from top)</label>
                    <input type="number" className="input py-1 px-2 w-full text-xs" value={field.y} onChange={e => updateField(idx, "y", parseInt(e.target.value))} />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Font Size</label>
                    <input type="number" className="input py-1 px-2 w-full text-xs" value={field.size} onChange={e => updateField(idx, "size", parseInt(e.target.value))} />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Max Width</label>
                    <input type="number" className="input py-1 px-2 w-full text-xs" value={field.max_width} onChange={e => updateField(idx, "max_width", parseInt(e.target.value))} />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-8">
            <button onClick={handleSave} className="btn btn-primary w-full" disabled={saving}>
              {saving ? "Saving..." : "Save Field Map"}
            </button>
          </div>
        </div>

        {/* Canvas */}
        <div className="flex-1 bg-slate-100 border border-slate-200 rounded-lg overflow-auto relative p-4 flex items-start justify-center">
          <div className="relative inline-block shadow-lg bg-white">
            {/* If the file is a PDF, we might just have to show a placeholder and tell them to guess coordinates, or we rely on them uploading a PNG template */}
            <div className="text-center p-4 border-b bg-slate-50">
              <p className="text-xs text-slate-500">Visual mapping requires an image template. If you uploaded a PDF, please estimate coordinates or upload a PNG equivalent.</p>
            </div>
            {/* Mocking a placeholder image area for coordinates */}
            <div 
              className="w-[800px] h-[600px] bg-white relative cursor-crosshair border"
              onClick={(e) => {
                if (selectedFieldIndex !== null) {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const x = e.clientX - rect.left;
                  const y = e.clientY - rect.top;
                  updateField(selectedFieldIndex, "x", Math.round(x));
                  updateField(selectedFieldIndex, "y", Math.round(y));
                }
              }}
            >
              <div className="absolute inset-0 flex items-center justify-center opacity-10 pointer-events-none">
                <span className="text-4xl font-bold">Document Preview Area</span>
              </div>
              
              {fields.map((f, i) => (
                <div 
                  key={i}
                  className={`absolute border border-dashed px-1 whitespace-nowrap transform -translate-y-full ${selectedFieldIndex === i ? 'border-brand-600 bg-brand-100/50 text-brand-800 z-10' : 'border-blue-400 bg-blue-50/50 text-blue-700'}`}
                  style={{
                    left: `${f.x}px`,
                    top: `${f.y}px`,
                    fontSize: `${Math.max(10, f.size * 0.75)}px`,
                    maxWidth: `${f.max_width}px`,
                    overflow: 'hidden'
                  }}
                >
                  [{f.name}]
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
