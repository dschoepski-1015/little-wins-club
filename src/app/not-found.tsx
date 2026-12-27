import Link from 'next/link'

export default function NotFound() {
  return <div className="py-16 text-center"><h1 className="text-2xl font-extrabold">This page wandered off</h1><Link href="/" className="btn btn-main mt-4">Back home</Link></div>
}
