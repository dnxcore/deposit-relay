import { money, openClaim, type Flat } from '../model.ts';
import { Address, Money } from './bits.tsx';

export function Shares({ flat, you, now }: { flat: Flat; you: string | null; now: number }) {
  return (
    <ul className="shares">
      {flat.shares.map((share, seat) => {
        const claim = openClaim(flat, share, now);
        return (
          <li key={seat} className={share.leaving ? 'share leaving' : 'share'}>
            <p className="share-name">
              {share.name} {share.holder === you && <span className="tag you">you</span>}
            </p>
            <p className="share-held">
              <Money amount={share.held} />
              {share.held !== share.agreed && <small> of {money(share.agreed)}</small>}
            </p>
            <p>
              <Address id={share.holder} />
            </p>
            <p className="tags">
              {share.held === 0n && !flat.full && <span className="tag">not paid in</span>}
              {share.leaving && <span className="tag warn">Leaving</span>}
              {share.leaving && share.approved && (
                <span className="tag ok">{share.approved_name} approved</span>
              )}
              {claim > 0n && (
                <span className="tag warn" title={share.claim_reason}>
                  {money(claim)} claimed
                </span>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
