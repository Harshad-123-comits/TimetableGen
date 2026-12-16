import React, { useState } from 'react';
import { constraintApi } from '../services/constraintApi';
import ConstraintProposalPreview from '../components/constraints/ConstraintProposalPreview';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import { Brain, Sparkles, AlertCircle } from 'lucide-react';

const AIConstraintAssistant = () => {
  const [input, setInput] = useState('');
  const [result, setResult] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  const handleAnalyze = async () => {
    if (!input.trim()) return;
    setIsLoading(true);
    setResult(null);

    try {
      const response = await constraintApi.parseNaturalLanguageConstraint(input);
      setResult(response);
      if (response.status === 'NO_SUPPORTED_CONSTRAINT') {
        toast.error('Unsupported constraint format', { icon: '🤖' });
      } else if (response.status === 'PROPOSAL') {
        toast.success('Constraint parsed successfully!', { icon: '✨' });
      }
    } catch (err) {
      setResult({ status: 'ERROR', errorMessage: err.message });
      toast.error(err.message || 'Error parsing with AI. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleApprove = async (editedConstraint) => {
    setIsLoading(true);
    try {
      const toSave = { ...editedConstraint, source: 'GEMINI' };
      await constraintApi.createConstraint(toSave);
      setResult(null); 
      setInput(''); 
      toast.success('Constraint successfully saved!');
    } catch (err) {
      toast.error(err.message || 'Failed to save constraint.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleClarifySubmit = (clarification) => {
    setInput((prev) => prev + '\nClarification: ' + clarification);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="flex items-center space-x-4 mb-8">
        <div className="p-3 bg-purple-500/10 rounded-2xl border border-purple-500/20 shadow-inner">
          <Brain className="w-8 h-8 text-purple-400" />
        </div>
        <div>
          <h2 className="text-3xl font-black text-white tracking-tight">AI Constraint Assistant</h2>
          <p className="text-slate-400 mt-1">Describe complex scheduling rules in natural language. Gemini will analyze and structure them.</p>
        </div>
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-[#1E293B]/80 backdrop-blur-xl rounded-2xl p-6 shadow-2xl border border-slate-700/50"
      >
        <textarea
          className="w-full bg-[#0F172A] text-slate-200 rounded-xl p-5 focus:ring-2 focus:ring-purple-500/50 border border-slate-700 transition-all outline-none resize-y min-h-[120px] placeholder:text-slate-600 font-medium"
          placeholder="e.g. Professor Patil should not have more than two consecutive lectures on Mondays..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isLoading}
        />
        <div className="mt-5 flex justify-end">
          <button 
            onClick={handleAnalyze}
            disabled={isLoading || !input.trim()}
            className="flex items-center space-x-2 bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 disabled:opacity-50 text-white font-semibold px-8 py-3 rounded-xl transition-all duration-300 shadow-lg shadow-purple-500/20 transform hover:-translate-y-0.5 active:translate-y-0"
          >
            {isLoading ? (
              <span className="flex items-center">
                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                Analyzing Model...
              </span>
            ) : (
              <>
                <Sparkles className="w-5 h-5 mr-2" />
                <span>Analyze Rule</span>
              </>
            )}
          </button>
        </div>
      </motion.div>

      <AnimatePresence mode="wait">
        {result && result.status === 'NEEDS_CLARIFICATION' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-yellow-500/10 border border-yellow-500/20 rounded-2xl p-6 shadow-xl">
            <h3 className="text-yellow-400 font-bold mb-4 flex items-center"><AlertCircle className="w-5 h-5 mr-2" /> More information is required:</h3>
            <ul className="list-disc pl-5 text-slate-300 space-y-2">
              {result.questions?.map((q, i) => <li key={i}>{q}</li>)}
            </ul>
          </motion.div>
        )}

        {result && result.status === 'ENTITY_AMBIGUOUS' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-orange-500/10 border border-orange-500/20 rounded-2xl p-6 shadow-xl">
            <h3 className="text-orange-400 font-bold mb-4 flex items-center"><AlertCircle className="w-5 h-5 mr-2" /> Multiple entities match your request:</h3>
            <ul className="space-y-3">
              {result.matches?.map((match, i) => (
                <li key={i} className="flex items-center justify-between p-3 bg-[#0F172A] rounded-xl border border-slate-700/50">
                  <div className="flex items-center space-x-3 text-slate-300 font-medium">
                    <span className="w-2.5 h-2.5 rounded-full bg-orange-400 shadow-[0_0_8px_rgba(251,146,60,0.6)]"></span>
                    <span>{match.name || match.id || JSON.stringify(match)}</span>
                  </div>
                  <button
                    onClick={() => handleClarifySubmit(`It should be ${match.name || match.id}`)}
                    className="text-xs font-bold text-white bg-slate-700 hover:bg-slate-600 px-4 py-2 rounded-lg transition-colors"
                  >
                    Select Match
                  </button>
                </li>
              ))}
            </ul>
          </motion.div>
        )}

        {result && result.status === 'NO_SUPPORTED_CONSTRAINT' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-slate-800/50 border border-slate-700 rounded-2xl p-6 text-center py-10 shadow-xl">
            <div className="mx-auto w-16 h-16 bg-slate-800 rounded-full flex items-center justify-center mb-4">
              <Brain className="w-8 h-8 text-slate-500" />
            </div>
            <h3 className="text-slate-300 font-bold text-lg mb-2">Unsupported Constraint</h3>
            <p className="text-slate-400 max-w-md mx-auto">
              This request does not correspond to a supported scheduling constraint schema. Please try phrasing it differently or check the registry.
            </p>
          </motion.div>
        )}

        {result && result.status === 'ERROR' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-red-500/10 border border-red-500/20 rounded-2xl p-6 text-center py-10 shadow-xl">
            <div className="mx-auto w-16 h-16 bg-red-900/30 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="w-8 h-8 text-red-500" />
            </div>
            <h3 className="text-red-400 font-bold text-lg mb-2">Unable to process constraint</h3>
            <p className="text-slate-400 max-w-md mx-auto">
              {result.errorMessage || 'An unexpected error occurred while contacting the AI service.'}
            </p>
          </motion.div>
        )}

        {result && result.status === 'INVALID_OUTPUT' && (
          <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-red-500/10 border border-red-500/20 rounded-2xl p-6 text-center py-10 shadow-xl">
            <div className="mx-auto w-16 h-16 bg-red-900/30 rounded-full flex items-center justify-center mb-4">
              <AlertCircle className="w-8 h-8 text-red-500" />
            </div>
            <h3 className="text-red-400 font-bold text-lg mb-2">Invalid Input</h3>
            <p className="text-slate-400 max-w-md mx-auto">
              The AI could not understand this input as a scheduling constraint. Please describe a rule related to faculty, subjects, or time.
            </p>
          </motion.div>
        )}

        {result && result.status === 'PROPOSAL' && result.constraint && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
            <ConstraintProposalPreview 
              proposal={result.constraint} 
              originalInput={input}
              onApprove={handleApprove}
              onReject={() => setResult(null)}
              isLoading={isLoading}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AIConstraintAssistant;
