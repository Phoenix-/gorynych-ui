import { createRoot } from 'react-dom/client';
import { ThreadPreview } from '../../packages/ui/ThreadPreview';
import { fixture } from './fixture';
import 'virtual:playground-styles';

createRoot(document.getElementById('root')!).render(<ThreadPreview turns={fixture} />);
