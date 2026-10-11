import React, { useState } from 'react';
import { Icon, SearchBar, Card, Button } from '../../components/ui';
import { DEMO_INSTITUTIONS } from '../../data/mockData';

export default function InstitutionsPage({ navigate }: { navigate: (p: string) => void }) {
  const [search, setSearch] = useState('');
  const approved = DEMO_INSTITUTIONS.filter(i => i.status === 'approved' &&
    i.name.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="min-h-screen bg-[#F4F6F8]">
      <div className="max-w-5xl mx-auto px-6 py-10">
        <div className="flex items-start justify-between mb-8 flex-wrap gap-4">
          <div>
            <h1 className="text-2xl font-bold text-[#082F4D]">Approved Institutions</h1>
            <p className="text-sm text-[#6B7A8D] mt-1">
              These institutions have been verified by DDVS and are authorized to issue trusted digital credentials.
            </p>
          </div>
          <SearchBar value={search} onChange={setSearch} placeholder="Search institutions…" />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-8">
          {approved.map(inst => (
            <Card key={inst.id} hover className="p-5 flex items-center gap-4">
              <div className="w-14 h-14 rounded-xl bg-[#EEF8FF] border border-[#C0DEFF] flex items-center justify-center text-sm font-bold text-[#0A5FA3] shrink-0">
                {inst.code}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[#082F4D] text-sm">{inst.name}</p>
                <p className="text-xs text-[#6B7A8D] mt-0.5">{inst.email}</p>
                <p className="text-xs text-[#9BA8B5] mt-0.5">{inst.documentsIssued.toLocaleString()} credentials issued · Member since {new Date(inst.appliedDate).getFullYear()}</p>
              </div>
              <div className="shrink-0">
                <span className="flex items-center gap-1 text-xs font-semibold text-green-600 bg-green-50 border border-green-200 px-2 py-0.5 rounded">
                  <Icon name="check-circle" size={11} />
                  Approved
                </span>
              </div>
            </Card>
          ))}
        </div>

        {approved.length === 0 && (
          <div className="text-center py-16">
            <Icon name="building" size={40} className="text-[#D7DEE7] mx-auto mb-3" />
            <p className="text-[#6B7A8D]">No institutions match your search.</p>
          </div>
        )}

        <Card className="p-6 border-dashed text-center">
          <Icon name="plus" size={24} className="text-[#9BA8B5] mx-auto mb-2" />
          <h3 className="font-semibold text-[#082F4D] mb-1">Is your institution not listed?</h3>
          <p className="text-sm text-[#6B7A8D] mb-4">Register your institution to start issuing trusted digital credentials on DDVS.</p>
          <Button onClick={() => navigate('register-institution')} icon="arrow_right">Register your institution</Button>
        </Card>

        <div className="text-center mt-6">
          <button onClick={() => navigate('home')} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3]">← Back to home</button>
        </div>
      </div>
    </div>
  );
}
