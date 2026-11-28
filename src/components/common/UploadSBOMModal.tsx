import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, FileJson, Loader2, UploadCloud, X } from 'lucide-react';
import type { SBOMAnalysis } from '../../types';
import { uploadSBOM } from '../../services/api';

const MAX_FILE_SIZE = 5 * 1024 * 1024;

interface UploadSBOMModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadComplete: (analysis: SBOMAnalysis) => void;
}

export const UploadSBOMModal: React.FC<UploadSBOMModalProps> = ({
  isOpen,
  onClose,
  onUploadComplete,
}) => {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [format, setFormat] = useState<'cyclonedx' | 'spdx'>('cyclonedx');
  const [isProcessing, setIsProcessing] = useState(false);
  const [analysis, setAnalysis] = useState<SBOMAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const selectFile = (selected: File | undefined) => {
    setError(null);
    setAnalysis(null);
    if (!selected) return;
    if (selected.size > MAX_FILE_SIZE) {
      setFile(null);
      setError('SBOM files must be 5 MB or smaller.');
      return;
    }
    if (!selected.name.toLowerCase().endsWith('.json')) {
      setFile(null);
      setError('Select a JSON SBOM file.');
      return;
    }
    setFile(selected);
  };

  const handleStartAnalysis = async () => {
    if (!file) {
      setError('Choose an SBOM JSON file before starting analysis.');
      return;
    }
    setIsProcessing(true);
    setError(null);
    try {
      const uploadedAnalysis = await uploadSBOM(file, format);
      setAnalysis(uploadedAnalysis);
      onUploadComplete(uploadedAnalysis);
      setFile(null);
      setError(null);
      onClose();
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : 'SBOM upload failed.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFinish = () => {
    if (!analysis) return;
    onUploadComplete(analysis);
    setFile(null);
    setAnalysis(null);
    setError(null);
    onClose();
  };

  const handleClose = () => {
    if (isProcessing) return;
    setFile(null);
    setAnalysis(null);
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200">
      <div
        id="upload-sbom-dialog"
        className="w-full max-w-lg bg-[#111925] border border-[#263244] rounded-lg shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="p-4 border-b border-[#263244] flex items-center justify-between bg-[#151E2B]/80">
          <div className="flex items-center gap-2.5">
            <UploadCloud className="w-5 h-5 text-cyan-400" />
            <h3 className="text-sm font-semibold text-slate-100 font-display">
              Ingest Software Bill of Materials (SBOM)
            </h3>
          </div>
          <button
            onClick={handleClose}
            disabled={isProcessing}
            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-[#192333] transition-colors disabled:opacity-50"
            aria-label="Close upload dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {!analysis ? (
            <>
              <div>
                <label className="text-xs font-mono uppercase tracking-wider text-slate-400 block mb-2">
                  SBOM Specification
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {(['cyclonedx', 'spdx'] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setFormat(value)}
                      disabled={isProcessing}
                      className={`p-3 rounded border text-left transition-all ${
                        format === value
                          ? 'border-blue-500 bg-blue-500/10 text-slate-100'
                          : 'border-[#263244] bg-[#0B111A] text-slate-400 hover:border-slate-600'
                      }`}
                    >
                      <span className="font-semibold text-xs block text-cyan-400 font-mono">
                        {value === 'cyclonedx' ? 'CycloneDX JSON' : 'SPDX 2.x JSON'}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {value === 'cyclonedx' ? 'Component and dependency BOM' : 'Package and relationship document'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => fileInput.current?.click()}
                onDragOver={(event) => event.preventDefault()}
                onDrop={(event) => {
                  event.preventDefault();
                  selectFile(event.dataTransfer.files[0]);
                }}
                disabled={isProcessing}
                className="w-full border-2 border-dashed border-[#263244] hover:border-blue-500/60 rounded-lg p-6 flex flex-col items-center justify-center cursor-pointer bg-[#0B111A] transition-colors group disabled:opacity-60"
              >
                <span className="p-3 rounded-full bg-[#151E2B] text-cyan-400 group-hover:scale-110 transition-transform mb-3">
                  <FileJson className="w-6 h-6" />
                </span>
                <span className="text-xs font-medium text-slate-200">
                  {file ? file.name : 'Choose or drop an SBOM JSON file'}
                </span>
                <span className="text-[11px] text-slate-500 mt-1 font-mono">
                  Maximum file size: 5 MB
                </span>
              </button>
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(event) => selectFile(event.target.files?.[0])}
              />

              <div className="p-3 rounded bg-blue-950/30 border border-blue-500/20 text-xs text-blue-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Analysis uses relationships and advisory data present in the SBOM. OSV lookup is best-effort; unavailable data is not treated as zero risk.
                </span>
              </div>
              {isProcessing && (
                <div className="flex items-center justify-center gap-2 py-2 text-sm text-cyan-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Validating SBOM and analyzing dependency impact...
                </div>
              )}
              {error && (
                <p role="alert" className="text-xs text-red-300 bg-red-950/30 border border-red-500/30 rounded p-3">
                  {error}
                </p>
              )}
            </>
          ) : (
            <div className="py-4 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h4 className="text-base font-semibold text-slate-100 font-display">SBOM Analysis Complete</h4>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                {analysis.name}: {analysis.stats.totalDependencies} packages, {analysis.links.length} dependency links, and {analysis.findings.length} recorded findings.
              </p>
              <div className="inline-block p-2.5 rounded bg-[#0B111A] border border-[#263244] text-xs font-mono text-cyan-400">
                OSV data: {analysis.enrichmentStatus} · checked {analysis.enrichment.packagesChecked}/{analysis.enrichment.packagesEligible}
              </div>
              {analysis.warnings.length > 0 && (
                <p className="text-xs text-amber-300">{analysis.warnings[0]}</p>
              )}
            </div>
          )}
        </div>

        <div className="p-4 border-t border-[#263244] bg-[#151E2B]/80 flex items-center justify-end gap-3">
          {!analysis ? (
            <>
              <button
                onClick={handleClose}
                disabled={isProcessing}
                className="px-3.5 py-1.5 rounded text-xs font-medium text-slate-300 hover:text-slate-100 hover:bg-[#192333] border border-[#263244] transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleStartAnalysis}
                disabled={isProcessing || !file}
                className="px-4 py-1.5 rounded text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors disabled:opacity-50 flex items-center gap-1.5 shadow-lg shadow-blue-600/20"
              >
                {isProcessing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Upload & Analyze
              </button>
            </>
          ) : (
            <button
              onClick={handleFinish}
              className="px-4 py-1.5 rounded text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 transition-colors shadow-lg shadow-emerald-600/20"
            >
              Load Analysis
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
