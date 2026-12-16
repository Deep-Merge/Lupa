import View from './view';

// The signed-in area waits for the session check in the browser before it shows any figure,
// so these pages can't be prerendered for instant-navigation validation.
export const instant = false;

export default function Page(props: { params: Promise<{ id: string }> }) {
  return <View {...props} />;
}
