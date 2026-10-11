import React from 'react';
import { Button, Icon, Card } from '../../components/ui';

export default function HowItWorksPage({ navigate }: { navigate: (p: string) => void }) {
  return (
    <div className="min-h-screen bg-white">
      <div className="max-w-4xl mx-auto px-6 py-12">
        <div className="text-center mb-12">
          <h1 className="text-3xl font-bold text-[#082F4D] mb-3">How DDVS works</h1>
          <p className="text-[#6B7A8D] text-lg">Cryptographic trust, from issuance to verification.</p>
        </div>

        <div className="space-y-8 mb-12">
          {[
            { step: '01', title: 'Institution joins DDVS', icon: 'building', color: 'bg-[#EEF8FF] text-[#0A5FA3]',
              content: 'An educational or training institution applies through the DDVS platform. The platform team independently verifies the registration number, phone contact, web presence and email domain before approving access. Issuance is only possible after approval.',
            },
            { step: '02', title: 'Credential is issued and signed', icon: 'document-check', color: 'bg-green-50 text-green-600',
              content: 'Authorized institution staff upload a credential (or generate one from a template). The document is cryptographically signed using the institution\'s key. A unique document ID and QR code are generated and embedded. Any future alteration to the document will break the signature.',
            },
            { step: '03', title: 'Verification by anyone', icon: 'shield-check', color: 'bg-[#EEF8FF] text-[#0A5FA3]',
              content: 'Employers, agencies, or individuals can verify any DDVS credential without creating an account. They enter the document ID or scan the QR code on the DDVS verify page. The system checks the cryptographic signature, institution approval, and revocation status — instantly.',
            },
            { step: '04', title: 'Tamper detection', icon: 'alert', color: 'bg-amber-50 text-amber-600',
              content: 'If a PDF is modified after issuance (e.g. grade changed, date altered), its cryptographic hash will no longer match the original. DDVS will show a Tampered status rather than Verified, protecting employers and institutions from fraud.',
            },
            { step: '05', title: 'Revocation and audit', icon: 'clipboard', color: 'bg-[#EEF8FF] text-[#0A5FA3]',
              content: 'Institutions can revoke credentials at any time with a required reason. Revoked credentials show as Revoked in all verification results. All issuance, approval, verification and administrative actions are logged in a tamper-evident audit trail.',
            },
          ].map(item => (
            <Card key={item.step} className="p-6 flex items-start gap-5">
              <div className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${item.color}`}>
                <Icon name={item.icon} size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-black text-[#D7DEE7]">{item.step}</span>
                  <h3 className="text-base font-bold text-[#082F4D]">{item.title}</h3>
                </div>
                <p className="text-sm text-[#6B7A8D] leading-relaxed">{item.content}</p>
              </div>
            </Card>
          ))}
        </div>

        <div className="text-center">
          <Button onClick={() => navigate('verify')} size="lg" icon="shield-check">Try verifying a document</Button>
          <p className="mt-3 text-sm text-[#9BA8B5]">No account required · Takes under 5 seconds</p>
        </div>

        <div className="text-center mt-6">
          <button onClick={() => navigate('home')} className="text-xs text-[#6B7A8D] hover:text-[#0A5FA3]">← Back to home</button>
        </div>
      </div>
    </div>
  );
}
