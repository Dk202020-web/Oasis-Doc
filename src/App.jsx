import { lazy, Suspense } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import Navbar from './components/Navbar'
import Footer from './components/Footer'
import ErrorBoundary from './components/ErrorBoundary'
import PageLoader from './components/PageLoader'
import ScrollToTop from './components/ScrollToTop'
import PageMeta from './components/PageMeta'
import { ProtectedRoute, AdminRoute } from './components/RouteGuards'

// The landing page ships in the main bundle; every other page is loaded on
// demand so visitors never download the admin panel.
import Home from './pages/Home'

const ServicesLanding = lazy(() => import('./pages/ServicesLanding'))
const CategoryPage = lazy(() => import('./pages/CategoryPage'))
const ServiceDetail = lazy(() => import('./pages/ServiceDetail'))
const Cart = lazy(() => import('./pages/Cart'))
const OrderConfirmation = lazy(() => import('./pages/OrderConfirmation'))
const Suivi = lazy(() => import('./pages/Suivi'))
const MyOrders = lazy(() => import('./pages/MyOrders'))
const MyAccount = lazy(() => import('./pages/MyAccount'))
const MyDiplomaQuotes = lazy(() => import('./pages/MyDiplomaQuotes'))
const HowItWorks = lazy(() => import('./pages/HowItWorks'))
const FAQ = lazy(() => import('./pages/FAQ'))
const Privacy = lazy(() => import('./pages/Privacy'))
const Terms = lazy(() => import('./pages/Terms'))
const Contact = lazy(() => import('./pages/Contact'))
const Login = lazy(() => import('./pages/Login'))
const Signup = lazy(() => import('./pages/Signup'))
const ForgotPassword = lazy(() => import('./pages/ForgotPassword'))
const ResetPassword = lazy(() => import('./pages/ResetPassword'))
const DiplomaEquivalence = lazy(() => import('./pages/DiplomaEquivalence'))
const NotFound = lazy(() => import('./pages/NotFound'))

const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'))
const Dashboard = lazy(() => import('./pages/admin/Dashboard'))
const RequestsQueue = lazy(() => import('./pages/admin/RequestsQueue'))
const RequestDetail = lazy(() => import('./pages/admin/RequestDetail'))
const CatalogManager = lazy(() => import('./pages/admin/CatalogManager'))
const Settings = lazy(() => import('./pages/admin/Settings'))
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'))
const PricingRules = lazy(() => import('./pages/admin/PricingRules'))

export default function App() {
  const location = useLocation()

  return (
    <div className="flex min-h-screen flex-col">
      <ScrollToTop />
      <PageMeta />
      <Navbar />
      <main className="flex-1">
        <ErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/services" element={<ServicesLanding />} />
              <Route path="/equivalence-diplome" element={<DiplomaEquivalence />} />
              <Route path="/services/:slug" element={<CategoryPage />} />
              <Route path="/service/:id" element={<ServiceDetail />} />
              <Route path="/panier" element={<Cart />} />
              <Route path="/confirmation" element={<OrderConfirmation />} />
              <Route path="/suivi" element={<Suivi />} />
              <Route path="/comment-ca-marche" element={<HowItWorks />} />
              <Route path="/faq" element={<FAQ />} />
              <Route path="/confidentialite" element={<Privacy />} />
              <Route path="/conditions" element={<Terms />} />
              <Route path="/contact" element={<Contact />} />
              <Route path="/connexion" element={<Login />} />
              <Route path="/inscription" element={<Signup />} />
              <Route path="/mot-de-passe-oublie" element={<ForgotPassword />} />
              <Route path="/reinitialiser-mot-de-passe" element={<ResetPassword />} />

              <Route
                path="/mes-commandes"
                element={
                  <ProtectedRoute>
                    <MyOrders />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mon-compte"
                element={
                  <ProtectedRoute>
                    <MyAccount />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/mes-equivalences"
                element={
                  <ProtectedRoute>
                    <MyDiplomaQuotes />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/admin"
                element={
                  <AdminRoute>
                    <AdminLayout />
                  </AdminRoute>
                }
              >
                <Route index element={<Dashboard />} />
                <Route path="requests" element={<RequestsQueue />} />
                <Route path="requests/:id" element={<RequestDetail />} />
                <Route path="catalog" element={<CatalogManager />} />
                <Route path="admins" element={<AdminUsers />} />
                <Route path="settings" element={<Settings />} />
                <Route path="equivalences" element={<PricingRules />} />
              </Route>

              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </main>
      <Footer />
    </div>
  )
}
