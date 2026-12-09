import {Link} from 'react-router-dom';
import {POS} from './POS';
/** The same continuous sale and payment flow on phones and tablets. */
export function MobilePOS(){return <div className="reader-workspace bg-cream p-2"><nav aria-label="Sale navigation" className="flex shrink-0 gap-4 pb-2 text-sm"><Link to="/">Home</Link><Link to="/products">Products</Link></nav><POS/></div>;}
