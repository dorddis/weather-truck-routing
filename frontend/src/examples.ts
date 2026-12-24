/** Trips that were planned once and saved, so a visitor sees a full result at once. */
export const EXAMPLES = [
  { id: 'denver-billings', title: 'Denver to Billings', about: 'One of the three routes has a No Travel stretch' },
  { id: 'cheyenne-salt-lake-city', title: 'Cheyenne to Salt Lake City', about: 'Too much wind on I-80, so the longest route wins' },
  { id: 'seattle-salt-lake-city', title: 'Seattle to Salt Lake City', about: 'The safest route is not the fastest' },
] as const

export type ExampleId = (typeof EXAMPLES)[number]['id']

export const exampleUrl = (id: ExampleId) => `/examples/${id}.json`
