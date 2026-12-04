import { Link, Route, Routes } from 'react-router-dom'
import { Empty, Layout, Protected } from './components'
import Home from './pages/Home'
import RestaurantPage from './pages/RestaurantPage'
import Checkout from './pages/Checkout'
import { Orders, OrderTrack } from './pages/Orders'
import { Login, Register } from './pages/Auth'
import Owner from './pages/Owner'
import Rider from './pages/Rider'
import Admin from './pages/Admin'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="restaurant/:id" element={<RestaurantPage />} />
        <Route path="checkout" element={<Checkout />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />
        <Route path="orders" element={<Protected roles={['customer']}><Orders /></Protected>} />
        <Route path="orders/:id" element={<Protected><OrderTrack /></Protected>} />
        <Route path="owner" element={<Protected roles={['owner']}><Owner /></Protected>} />
        <Route path="rider" element={<Protected roles={['rider']}><Rider /></Protected>} />
        <Route path="admin" element={<Protected roles={['admin']}><Admin /></Protected>} />
        <Route
          path="*"
          element={
            <div className="container">
              <Empty icon="" title="This page is off the menu">
                <Link to="/" className="btn">Back to restaurants</Link>
              </Empty>
            </div>
          }
        />
      </Route>
    </Routes>
  )
}
