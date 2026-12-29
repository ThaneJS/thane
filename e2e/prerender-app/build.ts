import { defineBuild } from 'thane/build';

// One of the users has a page of its own; the others get the page for paths without one
export default defineBuild({
  pages: { '/users/:id': [{ id: 1 }] },
  files: { '/users.txt': '1\n' },
});
