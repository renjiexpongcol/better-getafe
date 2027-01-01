import { Component, Suspense } from 'react'

// Shows nothing while a decoration loads, or if it cannot be loaded.
export default class Decoration extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? null : <Suspense fallback={null}>{this.props.children}</Suspense> }
}
