import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { PUBLIC_SERVICE_CATEGORIES } from '../data/publicServiceRegistry.js'
export default function ServicesSection() {
  return <section className="section services-section"><div className="container"><h2>Municipal services</h2><div className="services-grid">{PUBLIC_SERVICE_CATEGORIES.map(category => <Link className="service-card" key={category.id} to={`/services/directory?category=${encodeURIComponent(category.id)}`}><h3>{category.label}</h3><span>View information <ArrowRight size={16}/></span></Link>)}</div></div></section>
}
