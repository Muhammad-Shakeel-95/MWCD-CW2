import { Component } from 'react';

/** Catches rendering errors in one page so the rest of the app keeps working; resets when the page changes. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidUpdate(prev) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="alert bad" role="alert">
        <strong>This page could not be displayed.</strong> {String(this.state.error.message || this.state.error)}
        <div><button className="link" onClick={() => this.setState({ error: null })}>Try again</button></div>
      </div>
    );
  }
}
